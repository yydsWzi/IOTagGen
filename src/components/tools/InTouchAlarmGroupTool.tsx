import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HotTable } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import { Background, Controls, Handle, MiniMap, Position, ReactFlow, type Edge, type Node, type NodeProps, type ReactFlowInstance } from '@xyflow/react';
import { RootTopic, Topic, Workbook } from 'xmind-generator';
import { Download, Expand, FileUp, Layers, Maximize2, Minimize2, Network, PanelLeftClose, PanelLeftOpen, ScanSearch, Trash2 } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import 'handsontable/styles/handsontable.min.css';

registerAllModules();

type AlarmGroup = {
  id: string;
  name: string;
  parent: string;
  comment: string;
  sourceRow: number;
};

type AlarmGroupNodeData = {
  name: string;
  parent: string;
  comment: string;
  hasChildren: boolean;
  collapsed: boolean;
  onToggle: () => void;
};

type AlarmGroupNode = Node<AlarmGroupNodeData, 'alarmGroup'>;

const EMPTY_ROWS = 30;

function createEmptyRows(count = EMPTY_ROWS): (string | null)[][] {
  return Array.from({ length: count }, () => [null, null, null]);
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"') {
      if (quoted && next === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && next === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizeRows(rows: (string | null | undefined)[][]): string[][] {
  return rows.map((row) => [0, 1, 2].map((column) => (row[column] ?? '').toString().replace(/^\uFEFF/, '').trim()));
}

function extractAlarmGroups(rows: string[][]): AlarmGroup[] {
  const groups: AlarmGroup[] = [];
  const hasMarker = rows.some((row) => (row[0] ?? '').trim() === ':AlarmGroup');
  let sectionStart = hasMarker ? -1 : 0;

  const appendRows = (start: number, end: number) => {
    for (let index = start; index < end; index += 1) {
      const source = rows[index];
      const name = (source[0] ?? '').trim();
      if (!name || name.startsWith(':')) continue;
      groups.push({
        id: `alarm-group-${groups.length}`,
        name,
        parent: (source[1] ?? '').trim(),
        comment: (source[2] ?? '').trim(),
        sourceRow: index + 1,
      });
    }
  };

  rows.forEach((row, rowIndex) => {
    const marker = (row[0] ?? '').trim();
    if (marker === ':AlarmGroup') {
      sectionStart = rowIndex + 1;
      return;
    }
    if (marker === ':MemoryDisc') {
      if (sectionStart >= 0) {
        appendRows(sectionStart, rowIndex);
      }
      sectionStart = -1;
    }
  });

  if (sectionStart >= 0) {
    appendRows(sectionStart, rows.length);
  }
  return groups;
}

function decodeCsv(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes);
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  return (utf8.match(/\ufffd/g)?.length ?? 0) > 0 ? new TextDecoder('gb18030').decode(bytes) : utf8;
}

function getGraph(groups: AlarmGroup[], collapsedIds: Set<string>, onToggle: (id: string) => void): {
  nodes: AlarmGroupNode[];
  edges: Edge[];
  missingParents: string[];
  depthById: Map<string, number>;
  hasChildrenIds: Set<string>;
  maxDepth: number;
  totalCount: number;
} {
  const names = new Set(groups.map((group) => group.name));
  const byName = new Map(groups.map((group) => [group.name, group]));
  const childrenById = new Map<string, AlarmGroup[]>();
  groups.forEach((group) => {
    const parent = byName.get(group.parent);
    if (!parent) return;
    const children = childrenById.get(parent.id) ?? [];
    children.push(group);
    childrenById.set(parent.id, children);
  });

  const depthById = new Map<string, number>();
  const depthVisiting = new Set<string>();
  const depthOf = (group: AlarmGroup): number => {
    if (depthById.has(group.id)) return depthById.get(group.id)!;
    if (depthVisiting.has(group.id)) return 0;
    depthVisiting.add(group.id);
    const parent = byName.get(group.parent);
    const depth = parent ? depthOf(parent) + 1 : 0;
    depthVisiting.delete(group.id);
    depthById.set(group.id, depth);
    return depth;
  };
  groups.forEach((group) => depthOf(group));
  const hasChildrenIds = new Set(childrenById.keys());
  const maxDepth = groups.reduce((max, group) => Math.max(max, depthById.get(group.id) ?? 0), -1);

  const isHidden = (group: AlarmGroup): boolean => {
    let parent = byName.get(group.parent);
    const seen = new Set<string>();
    while (parent && !seen.has(parent.id)) {
      if (collapsedIds.has(parent.id)) return true;
      seen.add(parent.id);
      parent = byName.get(parent.parent);
    }
    return false;
  };
  const visibleGroups = groups.filter((group) => !isHidden(group));
  const positionById = new Map<string, { x: number; y: number }>();
  const placing = new Set<string>();
  let leafIndex = 0;
  const place = (group: AlarmGroup, level: number) => {
    if (placing.has(group.id)) {
      const position = { x: leafIndex * 280, y: level * 190 };
      leafIndex += 1;
      positionById.set(group.id, position);
      return position;
    }
    placing.add(group.id);
    const children = (childrenById.get(group.id) ?? []).filter((child) => !isHidden(child));
    if (children.length === 0) {
      const position = { x: leafIndex * 280, y: level * 190 };
      positionById.set(group.id, position);
      leafIndex += 1;
      placing.delete(group.id);
      return position;
    }
    const childPositions = children.map((child) => place(child, level + 1));
    const x = childPositions.reduce((sum, position) => sum + position.x, 0) / childPositions.length;
    const position = { x, y: level * 190 };
    positionById.set(group.id, position);
    placing.delete(group.id);
    return position;
  };
  visibleGroups.filter((group) => !group.parent || !names.has(group.parent)).forEach((root) => place(root, 0));
  visibleGroups.forEach((group) => {
    if (!positionById.has(group.id)) place(group, 0);
  });
  const xOffset = leafIndex > 0 ? ((leafIndex - 1) * 280) / 2 : 0;
  const nodes = visibleGroups.map((group) => {
    const position = positionById.get(group.id) ?? { x: 0, y: 0 };
    const children = childrenById.get(group.id) ?? [];
    return {
      id: group.id,
      type: 'alarmGroup' as const,
      position: { x: position.x - xOffset, y: position.y },
      data: {
        name: group.name,
        parent: group.parent,
        comment: group.comment,
        hasChildren: children.length > 0,
        collapsed: collapsedIds.has(group.id),
        onToggle: () => onToggle(group.id),
      },
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
    } satisfies AlarmGroupNode;
  });
  const edges: Edge[] = groups
    .filter((group) => !isHidden(group) && group.parent && names.has(group.parent))
    .flatMap((group) => {
      const parent = groups.find((candidate) => candidate.name === group.parent)!;
      if (isHidden(parent)) return [];
      return [{ id: `${parent.id}-${group.id}`, source: parent.id, target: group.id, type: 'smoothstep' }];
    });
  const missingParents = Array.from(new Set(groups.filter((group) => group.parent && !names.has(group.parent)).map((group) => group.parent)));
  return { nodes, edges, missingParents, depthById, hasChildrenIds, maxDepth, totalCount: groups.length };
}

const AlarmGroupNodeView = ({ data }: NodeProps<AlarmGroupNode>) => (
  <div className="min-w-[190px] max-w-[230px] rounded-lg border border-orange-400/70 bg-gray-800 shadow-lg">
    <Handle type="target" position={Position.Top} className="!bg-orange-400" />
    <div className="border-b border-gray-700 bg-orange-500/15 px-3 py-2">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-orange-200" title={data.name}>{data.name}</p>
        {data.hasChildren && <button type="button" onClick={(event) => { event.stopPropagation(); data.onToggle(); }} className="nodrag nopan inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs text-orange-200 hover:bg-orange-400/20" title={data.collapsed ? '展开子组' : '折叠子组'} aria-label={data.collapsed ? '展开子组' : '折叠子组'}>{data.collapsed ? '+' : '−'}</button>}
      </div>
    </div>
    <div className="space-y-1 px-3 py-2 text-xs">
      <p className="truncate text-gray-400" title={data.parent || '无'}>父组：{data.parent || '无'}</p>
      <p className="line-clamp-2 text-gray-200" title={data.comment || '无注释'}>{data.comment || '无注释'}</p>
    </div>
    <Handle type="source" position={Position.Bottom} className="!bg-orange-400" />
  </div>
);

const nodeTypes = { alarmGroup: AlarmGroupNodeView };

export const InTouchAlarmGroupTool = () => {
  const [inputRows, setInputRows] = useState<(string | null)[][]>(createEmptyRows);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [tableOpen, setTableOpen] = useState(false);
  const [graphFullscreen, setGraphFullscreen] = useState(false);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<AlarmGroupNode> | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [displayDepth, setDisplayDepth] = useState<number | null>(null);
  const tableRef = useRef<any>(null);
  const graphRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => extractAlarmGroups(normalizeRows(inputRows)), [inputRows]);
  const toggleGroup = useCallback((id: string) => {
    setDisplayDepth(null);
    setCollapsedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const graph = useMemo(() => getGraph(groups, collapsedIds, toggleGroup), [groups, collapsedIds, toggleGroup]);

  const collapseToDepth = useCallback((depth: number) => {
    const next = new Set(groups.filter((group) => {
      const groupDepth = (graph.depthById.get(group.id) ?? 0) + 1;
      return groupDepth >= depth && graph.hasChildrenIds.has(group.id);
    }).map((group) => group.id));
    setCollapsedIds(next);
    setDisplayDepth(depth);
  }, [graph.depthById, graph.hasChildrenIds, groups]);

  const expandAll = useCallback(() => {
    setCollapsedIds(new Set());
    setDisplayDepth(null);
  }, []);

  const exportXmind = useCallback(async () => {
    if (groups.length === 0) {
      setError('当前没有可导出的报警组');
      return;
    }
    try {
      const duplicateNames = groups.filter((group, index) => groups.findIndex((candidate) => candidate.name === group.name) !== index);
      if (duplicateNames.length > 0) {
        setError(`存在重复报警组名称，无法生成 XMind：${Array.from(new Set(duplicateNames.map((group) => group.name))).join('、')}`);
        return;
      }
      const byName = new Map(groups.map((group) => [group.name, group]));
      const childrenByParent = new Map<string, AlarmGroup[]>();
      groups.forEach((group) => {
        const parentKey = byName.has(group.parent) ? group.parent : '';
        const children = childrenByParent.get(parentKey) ?? [];
        children.push(group);
        childrenByParent.set(parentKey, children);
      });
      const buildTopic = (group: AlarmGroup, ancestry = new Set<string>()) => {
        if (ancestry.has(group.id)) throw new Error(`报警组父子关系存在循环：${group.name}`);
        const nextAncestry = new Set(ancestry);
        nextAncestry.add(group.id);
        const topic = Topic(group.name);
        if (group.comment) topic.note(group.comment);
        const children = childrenByParent.get(group.name) ?? [];
        if (children.length > 0) topic.children(children.map((child) => buildTopic(child, nextAncestry)));
        return topic;
      };
      const root = RootTopic('报警组');
      const rootGroups = childrenByParent.get('') ?? [];
      if (rootGroups.length > 0) root.children(rootGroups.map((group) => buildTopic(group)));
      const archive = await Workbook(root).archive();
      const url = URL.createObjectURL(new Blob([new Uint8Array(archive)], { type: 'application/zip' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = '报警组层级.xmind';
      anchor.click();
      URL.revokeObjectURL(url);
      setError('');
    } catch (exportError) {
      console.error('XMind 导出失败', exportError);
      setError('XMind 文件生成失败，请检查报警组层级数据');
    }
  }, [groups]);

  const handleTableChange = useCallback(() => {
    const data = tableRef.current?.hotInstance?.getData();
    if (data) setInputRows(data as (string | null)[][]);
  }, []);

  const handleFile = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) {
      setError('请导入 CSV 文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rows = parseCsv(decodeCsv(reader.result as ArrayBuffer));
      setInputRows(rows.length >= EMPTY_ROWS ? rows : [...rows, ...createEmptyRows(EMPTY_ROWS - rows.length)]);
      setCollapsedIds(new Set());
      setDisplayDepth(null);
      setFileName(file.name);
      setError('');
    };
    reader.onerror = () => setError('CSV 文件读取失败');
    reader.readAsArrayBuffer(file);
  }, []);

  const handleClear = useCallback(() => {
    const empty = createEmptyRows();
    setInputRows(empty);
    setFileName('');
    setError('');
    setCollapsedIds(new Set());
    setDisplayDepth(null);
    tableRef.current?.hotInstance?.loadData(empty);
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => setGraphFullscreen(document.fullscreenElement === graphRef.current);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      await graphRef.current?.requestFullscreen?.();
    } catch {
      setError('当前浏览器不支持全屏显示');
    }
  }, []);

  const fitGraph = useCallback(() => {
    flowInstance?.fitView({ padding: 0.2, duration: 300 });
  }, [flowInstance]);

  useEffect(() => {
    if (!flowInstance || graph.nodes.length === 0) return;
    const frame = requestAnimationFrame(() => flowInstance.fitView({ padding: 0.2, duration: 300 }));
    return () => cancelAnimationFrame(frame);
  }, [flowInstance, graph.nodes.length, graph.edges.length]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-orange-500 px-3 py-2 text-sm font-medium text-white hover:bg-orange-600">
          <FileUp size={16} />
          导入 CSV
          <input type="file" accept=".csv,text/csv" onChange={handleFile} className="hidden" />
        </label>
        <button type="button" onClick={handleClear} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-red-300">
          <Trash2 size={15} />
          清空
        </button>
        <button type="button" onClick={() => setTableOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-600 px-3 py-2 text-sm text-gray-200 hover:bg-gray-700" title="打开表格输入">
          <PanelLeftOpen size={15} />
          表格输入
        </button>
        <button type="button" onClick={() => void exportXmind()} disabled={groups.length === 0} className="inline-flex items-center gap-1.5 rounded-lg border border-orange-500/60 px-3 py-2 text-sm text-orange-200 hover:bg-orange-500/15 disabled:cursor-not-allowed disabled:opacity-40" title="导出完整报警组树形结构为 XMind 文件">
          <Download size={15} />
          导出 XMind
        </button>
        <span className="text-xs text-gray-500">{fileName || '支持粘贴 CSV 表格内容'}</span>
        <span className="ml-auto text-xs text-gray-400">已识别 {groups.length} 个报警组</span>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {graph.missingParents.length > 0 && <p className="text-xs text-amber-300">未找到父组：{graph.missingParents.join('、')}。这些节点按根组显示。</p>}

      <div ref={graphRef} className={`space-y-2 overflow-hidden rounded-lg ${graphFullscreen ? 'bg-gray-950 p-4' : ''}`}>
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-300">
          <Network size={16} className="text-green-400" />
          <span>报警组层级图</span>
          <span className="text-xs font-normal text-gray-500">可拖动节点，滚轮缩放</span>
          <span className="text-xs font-normal text-gray-500">显示 {graph.nodes.length} / {graph.totalCount} 个组，共 {Math.max(graph.maxDepth + 1, 0)} 层</span>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
            <label className="inline-flex items-center gap-1 text-xs font-normal text-gray-400" title="批量折叠并显示到指定层级">
              <Layers size={14} className="text-orange-300" />
              <span>显示到</span>
              <select
                value={displayDepth ?? ''}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (value > 0) collapseToDepth(value);
                  else expandAll();
                }}
                disabled={graph.maxDepth < 1}
                className="rounded border border-gray-600 bg-gray-800 px-1.5 py-1 text-xs text-gray-200 outline-none focus:border-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="显示到指定层级"
              >
                <option value="">全部层级</option>
                {Array.from({ length: Math.max(graph.maxDepth + 1, 0) }, (_, index) => index + 1).map((depth) => (
                  <option key={depth} value={depth}>第 {depth} 层</option>
                ))}
              </select>
            </label>
            <button type="button" onClick={expandAll} disabled={collapsedIds.size === 0} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-300 hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40" title="展开全部子组"><Expand size={14} />展开全部</button>
            <button type="button" onClick={fitGraph} disabled={!flowInstance || groups.length === 0} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-300 hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40" title="适配视图"><ScanSearch size={14} />适配</button>
            <button type="button" onClick={toggleFullscreen} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-300 hover:bg-gray-700" title={graphFullscreen ? '退出全屏' : '全屏'}>
              {graphFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}{graphFullscreen ? '退出全屏' : '全屏'}
            </button>
          </div>
        </div>
        <div className={`${graphFullscreen ? 'h-[calc(100vh-5rem)]' : 'h-[680px]'} overflow-hidden rounded-lg border border-gray-600 bg-gray-900`}>
          {groups.length > 0 ? (
            <ReactFlow nodes={graph.nodes} edges={graph.edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.2 }} onInit={setFlowInstance} nodesDraggable nodesConnectable={false} elementsSelectable>
              <Background color="#374151" gap={24} />
              <Controls />
              <MiniMap nodeColor="#f97316" maskColor="rgba(17,24,39,0.65)" />
            </ReactFlow>
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-gray-500">导入 CSV 或粘贴报警组数据后显示层级图。支持带或不带 `:AlarmGroup` 标记，解析至 `:MemoryDisc` 行。</div>
          )}
        </div>
      </div>

      {tableOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="报警组表格输入">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-gray-600 bg-gray-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-gray-700 px-4 py-3">
              <Network size={16} className="text-orange-400" />
              <span className="text-sm font-medium text-gray-200">表格输入（A=组名，B=父组名，C=组注释）</span>
              <button type="button" onClick={() => setTableOpen(false)} className="ml-auto inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-300 hover:bg-gray-700" title="关闭表格输入"><PanelLeftClose size={14} />关闭</button>
            </div>
            <div className="space-y-2 overflow-auto p-4">
              <div className="overflow-hidden rounded-lg border border-gray-600">
                <HotTable
                  ref={tableRef}
                  data={inputRows}
                  colHeaders={[':AlarmGroup', 'Group', 'Comment']}
                  width="100%"
                  height={560}
                  rowHeaders
                  stretchH="all"
                  manualColumnResize
                  contextMenu
                  language="zh-CN"
                  copyPaste
                  undo
                  licenseKey="non-commercial-and-evaluation"
                  className="[&_td]:!bg-white [&_td]:!text-black [&_th]:!bg-gray-500 [&_th]:!text-white [&_.htCore]:!text-sm"
                  afterChange={(changes) => { if (changes) handleTableChange(); }}
                />
              </div>
              <p className="text-xs text-gray-500">带 `:AlarmGroup` 时从标记行后开始；省略该行时从第一行开始。两种方式都解析到下一个 `:MemoryDisc` 行，标记行本身不作为报警组。</p>
            </div>
          </div>
        </div>
      )}

      <div className="overflow-auto rounded-lg border border-gray-700">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-gray-700 text-gray-200"><tr><th className="px-3 py-2">组名</th><th className="px-3 py-2">父组名</th><th className="px-3 py-2">组注释</th><th className="px-3 py-2">源行</th></tr></thead>
          <tbody className="divide-y divide-gray-700 bg-gray-800 text-gray-300">
            {groups.map((group) => <tr key={group.id}><td className="px-3 py-2 font-medium text-orange-200">{group.name}</td><td className="px-3 py-2">{group.parent || '—'}</td><td className="px-3 py-2">{group.comment || '—'}</td><td className="px-3 py-2 text-gray-500">{group.sourceRow}</td></tr>)}
            {groups.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-gray-500">暂无报警组</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
};
