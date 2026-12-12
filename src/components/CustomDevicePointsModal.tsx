/**
 * @file CustomDevicePointsModal.tsx
 * @description 自定义设备点位配置弹窗组件
 * 用于在保存自定义设备配置前，让用户为每个IO点位配置名称和注释。
 * 支持类 Excel 的复制粘贴批量编辑，以及逐行删除。
 */

import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, useId } from 'react';
import { X, Trash2, Table2, GripVertical, Maximize2, Minimize2 } from 'lucide-react';
import { HotTable, type HotTableClass } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import { CustomDevicePoint } from '../types';
import 'handsontable/styles/handsontable.min.css';

registerAllModules();

interface CustomDevicePointsModalProps {
  isOpen: boolean;
  diPoints: number;
  doPoints: number;
  aiPoints: number;
  aoPoints: number;
  existingCustomPoints?: CustomDevicePoint[];
  onSave?: (points: CustomDevicePoint[]) => void;
  onCancel: () => void;
}

type IOType = 'DI' | 'DO' | 'AI' | 'AO';
const IO_TYPES: IOType[] = ['DI', 'DO', 'AI', 'AO'];

/** 每行点位在内部列表中的唯一标识 */
interface PointEntry {
  id: string;
  ioType: IOType;
  index: number; // 该类型内的序号（从1开始）
  tagName: string;
  comment: string;
  isNC: boolean; // DO点位是否使用NC触点
}

const BADGE_COLORS: Record<IOType, string> = {
  DI: 'bg-yellow-600',
  DO: 'bg-blue-600',
  AI: 'bg-purple-600',
  AO: 'bg-green-600',
};

const CustomDevicePointsModal: React.FC<CustomDevicePointsModalProps> = ({
  isOpen,
  diPoints,
  doPoints,
  aiPoints,
  aoPoints,
  existingCustomPoints,
  onSave,
  onCancel,
}) => {
  const titleId = useId();
  const [dragged, setDragged] = useState<PointEntry | null>(null);
  const [pointEntries, setPointEntries] = useState<PointEntry[]>([]);
  const [isExcelMode, setIsExcelMode] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [excelData, setExcelData] = useState<(string | null)[][]>([]);
  const hotTableRef = useRef<HotTableClass>(null);
  const expanded = isExcelMode && maximized;

  useLayoutEffect(() => {
    hotTableRef.current?.hotInstance?.refreshDimensions();
  }, [expanded]);

  // 当弹窗打开或点位数量变化时，初始化内部条目列表
  useEffect(() => {
    if (!isOpen) return;

    const totalCount = diPoints + doPoints + aiPoints + aoPoints;
    if (totalCount === 0) {
      setPointEntries([]);
      return;
    }

    const counts: Record<IOType, number> = {
      DI: diPoints,
      DO: doPoints,
      AI: aiPoints,
      AO: aoPoints,
    };

    const entries: PointEntry[] = [];
    for (const type of IO_TYPES) {
      const count = counts[type];
      for (let i = 0; i < count; i++) {
        let tagName = '';
        let comment = '';

        // 按 IO 类型分别匹配恢复 existingCustomPoints
        if (existingCustomPoints && existingCustomPoints.length > 0) {
          const sameTypePoints = existingCustomPoints.filter(p => p.ioType === type);
          if (sameTypePoints[i]) {
            tagName = sameTypePoints[i].tagName || '';
            comment = sameTypePoints[i].comment || '';
          }
        }

        entries.push({
          id: `${type}-${i}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ioType: type,
          index: i + 1,
          tagName,
          comment,
          isNC: (() => {
            if (existingCustomPoints) {
              const sameTypePoints = existingCustomPoints.filter(p => p.ioType === type);
              return sameTypePoints[i]?.isNC === true;
            }
            return false;
          })(),
        });
      }
    }

    setPointEntries(entries);
  }, [isOpen, diPoints, doPoints, aiPoints, aoPoints, existingCustomPoints]);

  // 更新单个点位的字段值
  const updateField = useCallback((entryId: string, field: 'tagName' | 'comment', value: string) => {
    setPointEntries(prev =>
      prev.map(entry =>
        entry.id === entryId ? { ...entry, [field]: value } : entry
      )
    );
  }, []);

  // 切换 NC 触点
  const toggleNC = useCallback((entryId: string) => {
    setPointEntries(prev =>
      prev.map(entry =>
        entry.id === entryId ? { ...entry, isNC: !entry.isNC } : entry
      )
    );
  }, []);

  // 删除单个点位
  const removeEntry = useCallback((entryId: string) => {
    setPointEntries(prev => {
      const filtered = prev.filter(entry => entry.id !== entryId);
      // 重新计算每种类型的序号
      const counters: Record<IOType, number> = { DI: 0, DO: 0, AI: 0, AO: 0 };
      return filtered.map(entry => {
        counters[entry.ioType] += 1;
        return { ...entry, index: counters[entry.ioType] };
      });
    });
  }, []);

  // 处理粘贴事件，支持从 Excel 复制多行两列数据
  const handlePaste = useCallback((startEntryId: string, field: 'tagName' | 'comment', e: React.ClipboardEvent) => {
    const raw = e.clipboardData.getData('text');
    if (!raw) return;

    // 单值粘贴且不包含制表符/换行符时，使用默认行为
    if (!raw.includes('\t') && !raw.includes('\n') && !raw.includes('\r')) {
      return;
    }

    e.preventDefault();

    const startIndex = pointEntries.findIndex(entry => entry.id === startEntryId);
    if (startIndex < 0) return;

    const rows = raw.split(/\r?\n/).filter(row => row.trim() !== '');
    const newEntries = [...pointEntries];

    rows.forEach((row, rowOffset) => {
      const cols = row.split('\t');
      const entryIndex = startIndex + rowOffset;
      if (entryIndex >= newEntries.length) return;

      const target = newEntries[entryIndex];
      if (cols.length >= 2) {
        target.tagName = cols[0];
        target.comment = cols[1];
      } else if (cols.length === 1) {
        target[field] = cols[0];
      }
    });

    setPointEntries(newEntries);
  }, [pointEntries]);

  // 根据 pointEntries 生成 Excel 模式表格数据（5 列：序号、类型、点位名称、点位注释、NC）
  const buildExcelData = useCallback((entries: PointEntry[]): (string | null)[][] => {
    return entries.map(entry => [
      String(entry.index),
      entry.ioType,
      entry.tagName,
      entry.comment,
      entry.ioType === 'DO' ? (entry.isNC ? '是' : '否') : '-',
    ]);
  }, []);

  // 当 pointEntries 变化时，同步 Excel 表格数据
  useEffect(() => {
    setExcelData(buildExcelData(pointEntries));
  }, [pointEntries, buildExcelData]);

  // 将 Excel 模式数据应用回 pointEntries
  const applyExcelData = useCallback(() => {
    setPointEntries(prev => {
      const newEntries = [...prev];
      excelData.forEach((row, idx) => {
        if (idx >= newEntries.length) return;
        const [_, __, tagName, comment, ncValue] = row;
        const entry = newEntries[idx];
        if (entry) {
          entry.tagName = (tagName ?? '').toString().trim();
          entry.comment = (comment ?? '').toString().trim();
          if (entry.ioType === 'DO') {
            const ncStr = (ncValue ?? '').toString().trim();
            entry.isNC = ncStr === '是' || ncStr === 'YES' || ncStr === 'Y' || ncStr === '1' || ncStr === 'TRUE';
          }
        }
      });
      return newEntries;
    });
    setIsExcelMode(false);
  }, [excelData]);

  // 计算实时点位数量
  const liveCounts = useMemo(() => {
    return pointEntries.reduce(
      (acc, entry) => {
        acc[entry.ioType] += 1;
        return acc;
      },
      { DI: 0, DO: 0, AI: 0, AO: 0 }
    );
  }, [pointEntries]);

  const totalPoints = pointEntries.length;

  const addPoint = (ioType: IOType) => {
    const id = `${ioType}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setPointEntries(previous => {
      const index = previous.filter(point => point.ioType === ioType).length + 1;
      const next = [...previous];
      const nextGroup = next.findIndex(point => IO_TYPES.indexOf(point.ioType) > IO_TYPES.indexOf(ioType));
      next.splice(nextGroup < 0 ? next.length : nextGroup, 0, { id, ioType, index, tagName: '', comment: '', isNC: false });
      return next;
    });
  };

  const movePoint = (target: PointEntry) => {
    if (!dragged || dragged.ioType !== target.ioType || dragged.id === target.id) return;
    const next = [...pointEntries];
    const from = next.findIndex(point => point.id === dragged.id);
    const to = next.findIndex(point => point.id === target.id);
    next.splice(to, 0, next.splice(from, 1)[0]);
    let index = 0;
    setPointEntries(next.map(point => point.ioType === target.ioType ? { ...point, index: ++index } : point));
    setDragged(null);
  };

  // 判断是否所有字段都已填写（用于保存按钮的 disabled 状态）
  const isAllFilled = pointEntries.every(
    entry => entry.tagName.trim() !== '' && entry.comment.trim() !== ''
  );
  const canSave = totalPoints > 0 && isAllFilled;

  // 保存操作
  const handleSave = () => {
    const points: CustomDevicePoint[] = pointEntries.map(entry => ({
      tagName: entry.tagName.trim(),
      comment: entry.comment.trim(),
      ioType: entry.ioType,
      isNC: entry.ioType === 'DO' ? entry.isNC : undefined,
    }));
    onSave?.(points);
  };

  if (!isOpen) return null;

  // 按 IO 类型分组显示
  const typeGroups = [
    { type: 'DI' as const, entries: pointEntries.filter(e => e.ioType === 'DI') },
    { type: 'DO' as const, entries: pointEntries.filter(e => e.ioType === 'DO') },
    { type: 'AI' as const, entries: pointEntries.filter(e => e.ioType === 'AI') },
    { type: 'AO' as const, entries: pointEntries.filter(e => e.ioType === 'AO') },
  ].filter(g => g.entries.length > 0);

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center bg-black/50 ${expanded ? 'p-2' : 'px-4'}`}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        onKeyDown={event => {
          if (event.key === 'Escape') onCancel();
        }}
        className={`w-full overflow-y-auto rounded-lg bg-gray-800 p-5 ${expanded
          ? 'flex h-full min-h-0 flex-col'
          : 'max-h-[90vh] max-w-[620px]'}`}>
        {/* 标题栏 */}
        <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-2">
          <h2 id={titleId} className="text-lg font-semibold text-white">自定义点位配置</h2>
          <div className="flex items-center gap-2">
            {totalPoints > 0 && <button
              onClick={() => {
                setMaximized(false);
                setIsExcelMode(prev => !prev);
              }}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                isExcelMode
                  ? 'bg-orange-500 text-white hover:bg-orange-600'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
              title={isExcelMode ? '切换为普通模式' : '切换为 Excel 模式，支持从 Excel 粘贴'}
            >
              <Table2 className="w-3.5 h-3.5" />
              {isExcelMode ? '退出 Excel 模式' : 'Excel 模式'}
            </button>}
            {isExcelMode && <button type="button" aria-pressed={expanded}
              onClick={() => setMaximized(value => !value)}
              className="flex items-center gap-1 rounded bg-gray-700 px-2.5 py-1.5 text-xs font-medium text-gray-300 hover:bg-gray-600">
              {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              {expanded ? '还原' : '最大化'}
            </button>}
            <button type="button" autoFocus aria-label="关闭" onClick={onCancel} className="text-gray-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 点位总数统计 */}
        <div className="mb-3 flex shrink-0 flex-wrap items-center gap-3 rounded bg-gray-700 px-3 py-2">
          <span className="text-xs text-gray-400">共</span>
          <span className="text-sm font-semibold text-white">{totalPoints}</span>
          <span className="text-xs text-gray-400">个点位：</span>
          {liveCounts.DI > 0 && (
            <span className="inline-flex items-center gap-1">
              <span className="text-xs px-1.5 py-0.5 rounded bg-yellow-600 text-white font-medium">DI</span>
              <span className="text-xs text-yellow-400 font-semibold">{liveCounts.DI}</span>
            </span>
          )}
          {liveCounts.DO > 0 && (
            <span className="inline-flex items-center gap-1">
              <span className="text-xs px-1.5 py-0.5 rounded bg-blue-600 text-white font-medium">DO</span>
              <span className="text-xs text-blue-400 font-semibold">{liveCounts.DO}</span>
            </span>
          )}
          {liveCounts.AI > 0 && (
            <span className="inline-flex items-center gap-1">
              <span className="text-xs px-1.5 py-0.5 rounded bg-purple-600 text-white font-medium">AI</span>
              <span className="text-xs text-purple-400 font-semibold">{liveCounts.AI}</span>
            </span>
          )}
          {liveCounts.AO > 0 && (
            <span className="inline-flex items-center gap-1">
              <span className="text-xs px-1.5 py-0.5 rounded bg-green-600 text-white font-medium">AO</span>
              <span className="text-xs text-green-400 font-semibold">{liveCounts.AO}</span>
            </span>
          )}
        </div>

        {!isExcelMode && (
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="text-xs text-gray-400">新增点位</span>
            {IO_TYPES.map(type => (
              <button key={type} type="button" onClick={() => addPoint(type)} aria-label={`新增 ${type} 点位`}
                className="rounded bg-gray-700 px-2 py-1 text-xs text-white hover:bg-gray-600">
                + {type}
              </button>
            ))}
          </div>
        )}

        {/* 提示信息 */}
        {totalPoints > 0 && <div className="mb-3 shrink-0 rounded bg-gray-700 px-3 py-1.5 text-xs text-gray-400">
          {isExcelMode ? (
            <p>Excel 模式：可直接从 Excel 复制五列数据（序号、类型、点位名称、点位注释、NC）后粘贴到下方表格，点击「应用」写入。</p>
          ) : (
            <>
              <p>支持从 Excel 复制多行数据后粘贴到下方表格；删除点位后总数会同步更新。</p>
              <p>拖动序号可调整同类型点位的 IO 生成顺序。</p>
              <p>导出时将自动添加设备名称和下划线前缀（如：设备名_点位名称），此处只需填写点位本身的名称，不带下划线。</p>
            </>
          )}
        </div>}

        {totalPoints === 0 ? (
          <p className="text-sm text-gray-400">当前设备没有配置点位，请先选择要新增的点位类型。</p>
        ) : isExcelMode ? (
          <div className={expanded ? 'min-h-32 flex-1 overflow-hidden' : 'mb-3'}>
            <HotTable
              ref={hotTableRef}
              data={excelData}
              colHeaders={['序号', '类型', '点位名称', '点位注释', 'NC']}
              columns={[
                { data: 0, type: 'text', readOnly: true, className: 'htCenter htMiddle' },
                { data: 1, type: 'text', readOnly: true, className: 'htCenter htMiddle' },
                { data: 2, type: 'text', className: 'htMiddle' },
                { data: 3, type: 'text', className: 'htMiddle' },
                { data: 4, type: 'text', className: 'htCenter htMiddle' },
              ]}
              rowHeaders={false}
              width="100%"
              height={expanded ? '100%' : 'auto'}
              minRows={pointEntries.length || 1}
              maxRows={pointEntries.length || 1}
              maxCols={5}
              stretchH="all"
              licenseKey="non-commercial-and-evaluation"
              afterChange={(changes) => {
                if (!changes) return;
                setExcelData(prev => {
                  const next = prev.map(row => [...row]);
                  changes.forEach(([row, col, , newValue]) => {
                    if (row < next.length) {
                      next[row][col as number] = newValue as string | null;
                    }
                  });
                  return next;
                });
              }}
              afterPaste={(data) => {
                // 粘贴后根据实际数据行数自动同步
                setExcelData(prev => {
                  const next = prev.map(row => [...row]);
                  (data as (string | null)[][]).forEach((row, rowIdx) => {
                    const targetIdx = rowIdx;
                    if (targetIdx >= next.length) return;
                    row.forEach((cell, colIdx) => {
                      if (colIdx < next[targetIdx].length) {
                        next[targetIdx][colIdx] = cell;
                      }
                    });
                  });
                  return next;
                });
              }}
              className="custom-points-hot"
            />
          </div>
        ) : (
          <>
            {/* 表头 */}
            <div className="grid gap-2 mb-2 px-1" style={{ gridTemplateColumns: '44px 32px 1fr 1fr 40px 32px' }}>
              <span className="text-xs text-gray-500">类型</span>
              <span className="text-xs text-gray-500 text-center">序号</span>
              <span className="text-xs text-gray-500">点位名称 *</span>
              <span className="text-xs text-gray-500">点位注释 *</span>
              <span className="text-xs text-gray-500 text-center">NC</span>
              <span className="text-xs text-gray-500 text-center"></span>
            </div>

            {/* 按类型分组的点位行 */}
            {typeGroups.map(group => (
          <div key={group.type} className="mb-3">
            {/* 类型分组标题 */}
            <div className="flex items-center gap-2 mb-1.5">
              <span className={`text-xs px-2 py-0.5 rounded ${BADGE_COLORS[group.type]} text-white font-medium`}>
                {group.type}
              </span>
              <span className="text-xs text-gray-400">{group.entries.length} 个点位</span>
            </div>

            {/* 该类型下的所有点位行 */}
            {group.entries.map(entry => {
              const tagNameEmpty = entry.tagName.trim() === '';
              const commentEmpty = entry.comment.trim() === '';

              return (
                <div
                  key={entry.id}
                  onDragOver={event => {
                    if (dragged?.ioType === entry.ioType) {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                    }
                  }}
                  onDrop={event => {
                    if (dragged?.ioType === entry.ioType) {
                      event.preventDefault();
                      movePoint(entry);
                    }
                  }}
                  className="grid gap-2 mb-1.5 px-1 items-center"
                  style={{ gridTemplateColumns: '44px 32px 1fr 1fr 40px 32px' }}
                >
                  {/* IO 类型标签 */}
                  <div className="flex items-center">
                    <span className={`text-xs px-1.5 py-0.5 rounded ${BADGE_COLORS[entry.ioType]} text-white`}>
                      {entry.ioType}
                    </span>
                  </div>

                  {/* 序号 */}
                  <div className="flex items-center justify-center gap-0.5 text-xs text-gray-300 select-none cursor-grab"
                    draggable={group.entries.length > 1}
                    title="拖动调整同类型点位顺序"
                    onDragStart={event => {
                      event.dataTransfer.setData('text/plain', entry.id);
                      event.dataTransfer.effectAllowed = 'move';
                      setDragged(entry);
                    }}
                    onDragEnd={() => setDragged(null)}
                  >
                    {group.entries.length > 1 && <GripVertical className="w-3 h-3" />}
                    {entry.index}
                  </div>

                  {/* 点位名称输入 */}
                  <input
                    type="text"
                    value={entry.tagName}
                    onChange={(e) => updateField(entry.id, 'tagName', e.target.value)}
                    onPaste={(e) => handlePaste(entry.id, 'tagName', e)}
                    className={`bg-gray-700 text-white px-2 py-1 rounded border text-xs focus:outline-none ${
                      tagNameEmpty
                        ? 'border-red-500'
                        : 'border-gray-600 focus:border-orange-500'
                    }`}
                    placeholder="点位名称"
                  />

                  {/* 点位注释输入 */}
                  <input
                    type="text"
                    value={entry.comment}
                    onChange={(e) => updateField(entry.id, 'comment', e.target.value)}
                    onPaste={(e) => handlePaste(entry.id, 'comment', e)}
                    className={`bg-gray-700 text-white px-2 py-1 rounded border text-xs focus:outline-none ${
                      commentEmpty
                        ? 'border-red-500'
                        : 'border-gray-600 focus:border-orange-500'
                    }`}
                    placeholder="点位注释"
                  />

                  {/* NC触点勾选（仅DO点位） */}
                  <div className="flex items-center justify-center">
                    {entry.ioType === 'DO' ? (
                      <input
                        type="checkbox"
                        checked={entry.isNC}
                        onChange={() => toggleNC(entry.id)}
                        className="w-3.5 h-3.5 rounded border-gray-600 text-purple-500 focus:ring-purple-500 focus:ring-offset-0 cursor-pointer"
                        title="勾选后M列Feature显示为NC"
                      />
                    ) : (
                      <span className="text-xs text-gray-700">-</span>
                    )}
                  </div>

                  {/* 删除按钮 */}
                  <div className="flex items-center justify-center">
                    <button
                      onClick={() => removeEntry(entry.id)}
                      disabled={totalPoints === 1}
                      className="p-1 text-gray-500 hover:text-red-400 hover:bg-gray-700 rounded transition-colors"
                      title="删除该点位"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
          </>
        )}

        {/* 操作按钮 */}
        <div className="mt-4 flex shrink-0 justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-4 py-2 bg-gray-600 text-gray-300 rounded hover:bg-gray-500"
          >
            取消
          </button>
          {isExcelMode ? (
            <button
              onClick={applyExcelData}
              className="px-4 py-2 bg-orange-500 text-white rounded hover:bg-orange-600"
            >
              应用
            </button>
          ) : (
            <button
              onClick={handleSave}
              disabled={!canSave}
              className={`px-4 py-2 rounded ${
                canSave
                  ? 'bg-orange-500 text-white hover:bg-orange-600'
                  : 'bg-gray-600 text-gray-500 cursor-not-allowed'
              }`}
            >
              保存
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default CustomDevicePointsModal;
