import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Download, FileInput, Info, Loader2, Trash2 } from 'lucide-react';
import { useConfigStore } from '../../store/configStore';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../BusyInteractionGuard';
import {
  BUILTIN_STEP7_CFG_IO,
  BUILTIN_STEP7_CFG_SPEC,
  decodeStep7Cfg,
  describeStep7CfgRecord,
  encodeStep7Cfg,
  generateBuiltinStep7Cfg,
  generateStep7Cfg,
  getStep7CfgStationTemplates,
  parseStep7Cfg,
  type DecodedStep7Cfg,
  type ParsedStep7Cfg,
  type Step7CfgGenerationResult,
} from '../../export/tools/Step7CfgGenerator';
import builtinCfgText from '../../export/template/Step7AutoHw.cfg?raw';
import { isCommunicationModule } from '../../types';
import { getStationProtocol, STATION_PROTOCOLS } from '../../export/tools/StationCommunication';

type InputMode = 'file' | 'paste';

const builtinSource = builtinCfgText.replace(/\r?\n/g, '\r\n');
const builtinTemplate = parseStep7Cfg(builtinSource);

function getSafeFileName(value: string): string {
  return value.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '') || 'STEP7_Hardware';
}

export const AutoConfigTool: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const configs = useConfigStore((state) => state.configs);
  const activeConfigId = useConfigStore((state) => state.activeConfigId);
  const [selectedConfigId, setSelectedConfigId] = useState(activeConfigId);
  const [inputMode, setInputMode] = useState<InputMode>('file');
  const [sourceFileName, setSourceFileName] = useState('');
  const [decoded, setDecoded] = useState<DecodedStep7Cfg | null>(null);
  const [parsed, setParsed] = useState<ParsedStep7Cfg | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [stationKey, setStationKey] = useState('');
  const [generated, setGenerated] = useState<(Step7CfgGenerationResult & { file: Blob }) | null>(null);
  const [downloadLink, setDownloadLink] = useState<{ file: Blob; url: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelectedConfigId(activeConfigId);
    setGenerated(null);
  }, [activeConfigId]);

  useEffect(() => {
    if (!generated) {
      setDownloadLink(null);
      return;
    }
    const url = URL.createObjectURL(generated.file);
    setDownloadLink({ file: generated.file, url });
    return () => URL.revokeObjectURL(url);
  }, [generated]);

  const config = configs.find((item) => item.id === selectedConfigId) || configs[0];
  const projectStations = useMemo(() => config?.cabinets
    .filter((cabinet) => !cabinet.isCPUOnly)
    .flatMap((cabinet) => cabinet.stations.map((station) => ({ cabinet, station }))) || [], [config]);
  const protocol = config && getStationProtocol(config);
  const busProtocol = protocol === 'profibus' || protocol === 'controlnet';
  const requiresTemplate = Boolean(config) && !(config?.plcType === 'siemens' && config.slaveType === 'ET200SP-HA' && protocol === 'profinet');
  const isSupportedConfig = sourceFileName ? Boolean(config)
    : Boolean(config) && !requiresTemplate;
  const stationTemplates = useMemo(() => parsed ? getStep7CfgStationTemplates(parsed) : [], [parsed]);
  const isSupportedSource = Boolean(parsed?.stationName && parsed.fileVersion && stationTemplates.length);
  const templateError = parsed && !isSupportedSource ? '请提供包含 FILEVERSION、STATION 和完整从站的 HW Config CFG。' : '';

  const parseText = (text: string, fileName: string, decodedCfg?: DecodedStep7Cfg) => {
    const source = decodedCfg || { text: text.replace(/^\uFEFF/, ''), encoding: 'utf-8' as const, hasBom: text.startsWith('\uFEFF') };
    const result = parseStep7Cfg(source.text);
    setSourceFileName(fileName);
    setDecoded(source);
    setParsed(result);
    const stations = getStep7CfgStationTemplates(result);
    setStationKey(stations.length === 1 ? stations[0].key : '');
    setGenerated(null);
    setError('');
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    await waitForBusyGuardPaint();
    try {
      const decodedCfg = decodeStep7Cfg(new Uint8Array(await file.arrayBuffer()));
      parseText(decodedCfg.text, file.name, decodedCfg);
      setPasteText('');
    } catch (caught) {
      event.target.value = '';
      setSourceFileName(file.name);
      setParsed(null);
      setDecoded(null);
      setGenerated(null);
      setError(caught instanceof Error ? caught.message : 'CFG 文件解析失败。');
    } finally {
      setBusy(false);
    }
  };

  const handlePasteParse = async () => {
    if (!pasteText.trim()) {
      setError('请先粘贴完整 STEP 7 CFG 文本。');
      return;
    }
    setBusy(true);
    setError('');
    await waitForBusyGuardPaint();
    try {
      parseText(pasteText, 'pasted.cfg');
    } catch (caught) {
      setSourceFileName('pasted.cfg');
      setParsed(null);
      setDecoded(null);
      setGenerated(null);
      setError(caught instanceof Error ? caught.message : 'CFG 文本解析失败。');
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    if (fileRef.current) fileRef.current.value = '';
    setSourceFileName('');
    setDecoded(null);
    setParsed(null);
    setPasteText('');
    setStationKey('');
    setGenerated(null);
    setError('');
  };

  const generate = async () => {
    if (!config || (sourceFileName && (!parsed || !decoded || !stationKey))) return;
    setBusy(true);
    setError('');
    setGenerated(null);
    await waitForBusyGuardPaint();
    try {
      const result = parsed && decoded
        ? generateStep7Cfg(decoded.text, parsed, config, stationKey)
        : generateBuiltinStep7Cfg(builtinSource, builtinTemplate, config);
      const bytes = encodeStep7Cfg(result.text, decoded?.encoding ?? 'gb18030', decoded?.hasBom ?? false);
      setGenerated({ ...result, file: new Blob([bytes], { type: 'application/octet-stream' }) });
    } catch (caught) {
      setGenerated(null);
      setError(caught instanceof Error ? caught.message : 'CFG 生成失败。');
    } finally {
      setBusy(false);
    }
  };

  const physicalModules = parsed?.records.filter((record) => record.slot !== undefined && record.subslot === undefined) || [];

  return (
    <div className="space-y-5 text-white">
      <BusyInteractionGuard active={busy} />
      <div className="flex items-center gap-2">
        <button
          onClick={onBack}
          className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-700 hover:text-white transition-colors"
          aria-label="返回 STEP7 工具"
        >
          <ArrowLeft size={18} />
        </button>
        <div>
          <h3 className="text-base font-semibold">自动组态</h3>
        </div>
      </div>

      <div className="rounded-lg border border-gray-700 bg-gray-700/30 p-4 text-sm text-gray-300">
        <div className="flex gap-2">
          <Info size={17} className="mt-0.5 shrink-0 text-orange-400" />
          <p>内置模板适用于 410-5H + ET200SP HA 单子网 PROFINET。BUS 项目请上传或粘贴完整的 CFG 底稿。生成时沿用底稿的 CPU、网络和从站架构，按项目配置批量复制从站和 I/O 模块。底稿须包含所需的 I/O 类型、点数和地址规格。</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-gray-700 bg-gray-800 p-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium text-orange-300">CFG 底稿{requiresTemplate ? '（必填）' : '（可选）'}</h4>
            <div className="inline-flex rounded-md border border-gray-600 bg-gray-900 p-0.5">
              <button type="button" onClick={() => setInputMode('file')} className={`rounded px-2.5 py-1 text-xs ${inputMode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>文件</button>
              <button type="button" onClick={() => setInputMode('paste')} className={`rounded px-2.5 py-1 text-xs ${inputMode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>粘贴</button>
            </div>
          </div>
          {inputMode === 'file' ? (
            <input ref={fileRef} type="file" accept=".cfg,.txt" onChange={(event) => void handleFileChange(event)} className="block w-full text-sm text-gray-300 file:mr-3 file:rounded file:border-0 file:bg-orange-500 file:px-3 file:py-2 file:text-white" />
          ) : (
            <>
              <textarea value={pasteText} onChange={(event) => setPasteText(event.target.value)} className="h-40 w-full rounded border border-gray-600 bg-gray-900 p-3 font-mono text-xs text-gray-200" placeholder="粘贴完整 CFG 文本" />
              <button type="button" onClick={() => void handlePasteParse()} disabled={busy || !pasteText.trim()} className="rounded bg-orange-500 px-3 py-2 text-xs text-white disabled:opacity-50">解析 CFG</button>
            </>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="truncate text-xs text-gray-400">{sourceFileName || (requiresTemplate ? '请上传或粘贴项目 CFG 底稿' : '使用内置 CS-GMS-PLC01 模板')}</span>
            <button type="button" onClick={clear} disabled={busy || (!sourceFileName && !pasteText)} className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs text-gray-400 hover:bg-gray-700 hover:text-red-300 disabled:opacity-40"><Trash2 size={13} />清除</button>
          </div>
          {!sourceFileName && !requiresTemplate && (
            <div className="space-y-1 rounded border border-gray-700 bg-gray-900 p-3 text-xs text-gray-300">
              <p>{BUILTIN_STEP7_CFG_SPEC}</p>
              <p>STEP 7 {builtinTemplate.step7Version} · FILEVERSION {builtinTemplate.fileVersion}</p>
              <p>{BUILTIN_STEP7_CFG_IO}</p>
            </div>
          )}
          {templateError && <p className="text-xs text-red-300">{templateError}</p>}
          {isSupportedSource && (
            <div className="block text-xs text-gray-300">
              <span id="auto-config-template-label">从站母版</span>
              <select aria-labelledby="auto-config-template-label" value={stationKey} onChange={(event) => {
                setStationKey(event.target.value);
                setGenerated(null);
                setError('');
              }} className="mt-1 w-full rounded border border-gray-600 bg-gray-900 px-2 py-2 text-sm text-white">
                <option value="" disabled>请选择要批量复制的从站</option>
                {stationTemplates.map((group) => (
                  <option key={group.key} value={group.key}>
                    {group.name || '未命名'} · {group.records.find((record) => record.slot === undefined)?.mlfb} · {group.key}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-lg border border-gray-700 bg-gray-800 p-4">
          <h4 className="text-sm font-medium text-orange-300">目标 PLC 配置</h4>
          {configs.length > 1 && (
            <div className="block text-xs text-gray-400">
              <span id="auto-config-plc-label">PLC</span>
              <select aria-labelledby="auto-config-plc-label" value={selectedConfigId} onChange={(event) => { setSelectedConfigId(event.target.value); setGenerated(null); }} className="mt-1 w-full rounded border border-gray-600 bg-gray-900 px-2 py-2 text-sm text-white">
                {configs.map((item, index) => <option key={item.id} value={item.id}>PLC {index + 1} · {item.plcModel || item.projectName}</option>)}
              </select>
            </div>
          )}
          {config && (
            <div className="rounded border border-gray-700 bg-gray-900 p-3 text-xs text-gray-300">
              <div>{config.plcModel || config.projectName}</div>
              <div className="mt-1 text-gray-500">{config.plcType} · {config.slaveType} · {protocol && STATION_PROTOCOLS[protocol].name} · {projectStations.length} 个站点</div>
            </div>
          )}
          {!sourceFileName && requiresTemplate && (
            <p className="text-xs text-amber-300">{busProtocol ? 'BUS 项目需要对应的 CFG 底稿。' : '请提供与当前 PLC 配置匹配的 CFG 底稿。'}</p>
          )}
          {projectStations.map(({ cabinet, station }) => (
            <div key={cabinet.id + ':' + station.id} className="rounded border border-gray-700 bg-gray-900 p-3 text-xs text-gray-300">
              <div>{cabinet.name} · {station.name}</div>
              <p className="mt-1 text-gray-400">{station.slots.filter((slot) => !isCommunicationModule(slot.moduleType))
                .map((slot) => slot.moduleType + ' S' + slot.slotNumber).join(' · ') || '未配置 I/O 模块'}</p>
            </div>
          ))}
          <button type="button" onClick={() => void generate()} disabled={busy || !isSupportedConfig || !projectStations.length || Boolean(sourceFileName && (!isSupportedSource || !stationKey))} className="inline-flex items-center gap-2 rounded bg-orange-500 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <FileInput size={16} />}
            生成 CFG
          </button>
          {error && <div role="alert" className="flex gap-2 rounded border border-red-500/40 bg-red-900/20 p-3 text-sm text-red-300"><AlertCircle size={17} className="mt-0.5 shrink-0" />{error}</div>}
        </section>
      </div>

      {parsed && (
        <section className="space-y-3 rounded-lg border border-gray-700 bg-gray-800 p-4">
          <div className="grid grid-cols-2 gap-2 text-xs text-gray-300 md:grid-cols-4">
            <div><span className="text-gray-500">STATION</span><div className="mt-1">{parsed.stationName || '未识别'}</div></div>
            <div><span className="text-gray-500">FILEVERSION</span><div className="mt-1">{parsed.fileVersion || '未识别'}</div></div>
            <div><span className="text-gray-500">STEP 7</span><div className="mt-1">{parsed.step7Version || '未识别'}</div></div>
            <div><span className="text-gray-500">IOADDRESS</span><div className="mt-1">{parsed.ioAddressGroups.length} 个</div></div>
          </div>
          {parsed.warnings.map((warning) => <p key={warning} className="text-xs text-amber-300">{warning}</p>)}
          <div className="overflow-x-auto rounded border border-gray-700">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-gray-900 text-gray-400"><tr><th className="px-3 py-2">系统 / IOADDRESS</th><th className="px-3 py-2">槽位</th><th className="px-3 py-2">MLFB / Version</th><th className="px-3 py-2">模块名称</th><th className="px-3 py-2">地址区</th><th className="px-3 py-2">ADDRESS</th></tr></thead>
              <tbody>
                {physicalModules.map((record, index) => (
                  <tr key={`${record.systemId}-${record.ioAddress}-${record.slot}-${record.subslot}-${index}`} className="border-t border-gray-700 text-gray-300">
                    <td className="px-3 py-2">{record.systemId} / {record.ioAddress ?? '—'}</td>
                    <td className="px-3 py-2">{describeStep7CfgRecord(record)}</td>
                    <td className="px-3 py-2 font-mono">{record.mlfb}{record.version ? ` ${record.version}` : ''}</td>
                    <td className="px-3 py-2">{record.moduleName || record.deviceName || '—'}</td>
                    <td className="px-3 py-2">{record.addresses.map((address) => address.direction === 'input' ? 'I' : 'Q').join(' / ') || '—'}</td>
                    <td className="px-3 py-2 font-mono">{record.addresses.map((address) => address.values.join(', ')).join(' / ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {generated && (
        <section className="space-y-3 rounded-lg border border-green-700/50 bg-green-900/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-green-200">已生成 {generated.stationCount} 个从站、{generated.moduleCount} 个 I/O 模块。</p>
            {downloadLink && downloadLink.file === generated.file && (
              <a href={downloadLink.url} download={`${getSafeFileName(generated.stationName)}_generated.cfg`}
                className="inline-flex items-center gap-2 rounded bg-green-600 px-3 py-2 text-sm text-white">
                <Download size={15} />下载 .cfg
              </a>
            )}
          </div>
          <textarea readOnly value={generated.text} className="h-64 w-full rounded border border-gray-700 bg-gray-950 p-3 font-mono text-xs text-gray-300" />
        </section>
      )}
    </div>
  );
};
