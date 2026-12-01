import React, { useMemo, useState } from 'react';
import { HotTable } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import type { CellMeta } from 'handsontable/settings';
import 'handsontable/styles/handsontable.min.css';
import { AlertTriangle, Calculator, Table2, X } from 'lucide-react';

registerAllModules();

const CS_RESERVED = { code: 312382, data: 154236 };

const DET_OPTIONS = [
  { value: 'DET_SUB_5_3', label: 'DET_SUB_5_3', codeBase: 482 },
  { value: 'DET_SUB_5_5', label: 'DET_SUB_5_5', codeBase: 526 },
  { value: 'DET_SUB_10_10', label: 'DET_SUB_10_10', codeBase: 746 },
] as const;

const CODE_THRESHOLDS = Array.from({ length: 16 }, (_, index) => (index + 1) * 1024);
const DATA_THRESHOLDS = Array.from({ length: 16 }, (_, index) => (index + 1) * 1024);
const PO_MATRIX = [
  [90, 141, 192, 243, 294, 346, 397, 448, 499, 550, 602, 653, 704, 755, 806, 858],
  [141, 192, 243, 294, 346, 397, 448, 499, 550, 602, 653, 704, 755, 806, 858, 909],
  [192, 243, 294, 346, 397, 448, 499, 550, 602, 653, 704, 755, 806, 858, 909, 960],
  [243, 294, 346, 397, 448, 499, 550, 602, 653, 704, 755, 806, 858, 909, 960, 1011],
  [294, 346, 397, 448, 499, 550, 602, 653, 704, 755, 806, 858, 909, 960, 1011, 1062],
  [346, 397, 448, 499, 550, 602, 653, 704, 755, 806, 858, 909, 960, 1011, 1062, 1114],
  [397, 448, 499, 550, 602, 653, 704, 755, 806, 858, 909, 960, 1011, 1062, 1114, 1165],
  [448, 499, 550, 602, 653, 704, 755, 806, 858, 909, 960, 1011, 1062, 1114, 1165, 1216],
  [499, 550, 602, 653, 704, 755, 806, 858, 909, 960, 1011, 1062, 1114, 1165, 1216, 1267],
  [550, 602, 653, 704, 755, 806, 858, 909, 960, 1011, 1062, 1114, 1165, 1216, 1267, 1318],
  [602, 653, 704, 755, 806, 858, 909, 960, 1011, 1062, 1114, 1165, 1216, 1267, 1318, 1370],
  [653, 704, 755, 806, 858, 909, 960, 1011, 1062, 1114, 1165, 1216, 1267, 1318, 1370, 1421],
  [704, 755, 806, 858, 909, 960, 1011, 1062, 1114, 1165, 1216, 1267, 1318, 1370, 1421, 1472],
  [755, 806, 858, 909, 960, 1011, 1062, 1114, 1165, 1216, 1267, 1318, 1370, 1421, 1472, 1523],
  [806, 858, 909, 960, 1011, 1062, 1114, 1165, 1216, 1267, 1318, 1370, 1421, 1472, 1523, 1574],
  [858, 909, 960, 1011, 1062, 1114, 1165, 1216, 1267, 1318, 1370, 1421, 1472, 1523, 1574, 1626],
];

// Full A1:S19 worksheet content from PO数量对照表.xlsx, including its axis labels, units and blank cells.
const PO_WORKSHEET_DATA: (string | number | null)[][] = [
  [null, 'Code', ...Array.from({ length: 16 }, (_, index) => index + 1), 'Mbyte'],
  ['Data', null, ...DATA_THRESHOLDS, 'Kbyte'],
  ...PO_MATRIX.map((row, index) => [index + 1, DATA_THRESHOLDS[index], ...row, null]),
  ['Mbyte', 'Kbyte', ...Array.from({ length: 17 }, () => null)],
];

// Excel cell style IDs captured from every cell in the source worksheet range A1:S19.
const PO_WORKSHEET_STYLE_IDS = [
  '2333333333333333333',
  '3244444444444444444',
  '5466666666677777771',
  '5466666666777777771',
  '5466666667777777771',
  '5466666677777777741',
  '5466666777777777441',
  '5466667777777774441',
  '5466677777777744441',
  '5466777777777444441',
  '5467777777774444441',
  '5477777777744444441',
  '5477777777444444441',
  '5477777774444444441',
  '5477777744444444441',
  '5477777444444444481',
  '5477774444444444881',
  '5477744444444448881',
  '3411111111111111111',
];

const getPoWorksheetCellMeta = (row: number, column: number): CellMeta => ({
  readOnly: true,
  className: `po-worksheet-style-${PO_WORKSHEET_STYLE_IDS[row]?.[column] ?? '0'}`,
});

const PO_WORKSHEET_CSS = `
  .po-workbook-table .htCore td { font-family: "Microsoft YaHei", "微软雅黑", sans-serif; font-size: clamp(8px, 0.72vw, 13px); line-height: normal; text-align: center; vertical-align: middle; color: #000; padding: 0 2px; border-color: #d9d9d9; }
  .po-workbook-table .wtHolder, .po-workbook-table .wtHider, .po-workbook-table .wtSpreader { background: #fff; }
  .po-workbook-table td.po-worksheet-style-1 { font-family: "SimSun", "宋体", serif; font-size: clamp(8px, 0.72vw, 13px); font-weight: 400; }
  .po-workbook-table td.po-worksheet-style-2 { font-weight: 700; }
  .po-workbook-table td.po-worksheet-style-3 { font-weight: 700; background-color: #e7e6e6 !important; }
  .po-workbook-table td.po-worksheet-style-4 { font-weight: 400; background-color: #fff !important; }
  .po-workbook-table td.po-worksheet-style-5 { font-weight: 400; background-color: #e7e6e6 !important; }
  .po-workbook-table td.po-worksheet-style-6 { font-weight: 400; background-color: #f5b482 !important; }
  .po-workbook-table td.po-worksheet-style-7 { font-weight: 400; background-color: #c8e5b3 !important; }
  .po-workbook-table td.po-worksheet-style-8 { font-weight: 400; background-color: #d4f4f2 !important; }
`;

type CountKey = 'detectors' | 'emo' | 'alarmLamps' | 'valveOutputs' | 'vg' | 'ptht' | 'ioModules' | 'commSlaves';

const COUNT_FIELDS: Array<{ key: CountKey; label: string; code: number; data: number; hint?: string }> = [
  { key: 'emo', label: 'EMO 点位', code: 534, data: 43 },
  { key: 'alarmLamps', label: '报警灯点位', code: 185, data: 18 },
  { key: 'valveOutputs', label: '阀门输出点位', code: 133, data: 8.1 },
  { key: 'vg', label: 'VG 点位', code: 114.4, data: 6.2 },
  { key: 'ptht', label: 'PT/HT 点位', code: 97, data: 55 },
];

function formatNumber(value: number, fractionDigits = 1): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: fractionDigits });
}

function lookupPo(codeKb: number, dataKb: number): { po: number; codeIndex: number; dataIndex: number; overflow: boolean } {
  const rawCodeIndex = CODE_THRESHOLDS.findIndex((threshold) => codeKb <= threshold);
  const rawDataIndex = DATA_THRESHOLDS.findIndex((threshold) => dataKb <= threshold);
  const codeIndex = rawCodeIndex < 0 ? CODE_THRESHOLDS.length - 1 : rawCodeIndex;
  const dataIndex = rawDataIndex < 0 ? DATA_THRESHOLDS.length - 1 : rawDataIndex;
  return {
    po: PO_MATRIX[dataIndex][codeIndex],
    codeIndex,
    dataIndex,
    overflow: codeKb > CODE_THRESHOLDS[CODE_THRESHOLDS.length - 1] || dataKb > DATA_THRESHOLDS[DATA_THRESHOLDS.length - 1],
  };
}

export const PO415HCalculator: React.FC = () => {
  const [showMatrix, setShowMatrix] = useState(false);
  const [detType, setDetType] = useState<(typeof DET_OPTIONS)[number]['value']>('DET_SUB_5_3');
  const matrixHeight = Math.min((typeof window === 'undefined' ? 800 : window.innerHeight) - 150, 720);
  const [counts, setCounts] = useState<Record<CountKey, string>>({
    detectors: '0', emo: '0', alarmLamps: '0', valveOutputs: '0', vg: '0', ptht: '0', ioModules: '0', commSlaves: '0',
  });

  const values = useMemo(() => {
    const numeric = Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Math.max(0, Number(value) || 0)])) as Record<CountKey, number>;
    const detectorOption = DET_OPTIONS.find((option) => option.value === detType) || DET_OPTIONS[0];
    const extraDetectorUnits = Math.floor(numeric.detectors / 80);
    const detectorUnits = numeric.detectors + extraDetectorUnits;
    const deviceCode = detectorUnits * detectorOption.codeBase + COUNT_FIELDS.reduce((sum, field) => sum + numeric[field.key] * field.code, 0);
    const deviceData = detectorUnits * 57 + COUNT_FIELDS.reduce((sum, field) => sum + numeric[field.key] * field.data, 0);
    const baseCode = CS_RESERVED.code + deviceCode;
    const baseData = CS_RESERVED.data + deviceData;
    const totalCode = baseCode * 1.3;
    const totalData = baseData * 1.4;
    const codeMb = totalCode / (1024 * 1024);
    const dataMb = totalData / (1024 * 1024);
    const formulaPoRaw = Math.max(0, 51 * (codeMb + dataMb) - 12);
    const formulaPo = Math.round(formulaPoRaw);
    const codeKb = Math.ceil(totalCode / 1024);
    const dataKb = Math.ceil(totalData / 1024);
    const po = lookupPo(codeKb, dataKb);
    const ioPo = Math.ceil(numeric.ioModules / 5);
    const commPo = numeric.commSlaves * 4;
    const modelWithExtrasPo = formulaPo + ioPo + commPo;
    return {
      numeric, detectorOption, extraDetectorUnits, detectorUnits, deviceCode, deviceData, baseCode, baseData, totalCode, totalData,
      codeKb, dataKb, codeMb, dataMb, formulaPoRaw, formulaPo, po, ioPo, commPo, modelWithExtrasPo,
      estimatedPo: Math.max(po.po, modelWithExtrasPo),
    };
  }, [counts, detType]);

  const updateCount = (key: CountKey, value: string) => {
    if (value === '' || /^\d*(?:\.\d*)?$/.test(value)) setCounts((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="space-y-5">
      <div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300">
        <Calculator size={18} className="text-orange-400 flex-shrink-0" />
        <p>按 410-5H PO 数量对照表估算 Code/Data 资源。CS 预留固定计入；CFC 预留按 Code +30%、Data +40% 计算。结果为工程估算，实际授权请以项目实际编译结果为准。</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-gray-700/30 rounded-lg p-3"><p className="text-xs text-gray-400">CS 预留 Code</p><p className="text-lg font-mono text-orange-300">{formatNumber(CS_RESERVED.code, 0)} byte</p></div>
        <div className="bg-gray-700/30 rounded-lg p-3"><p className="text-xs text-gray-400">CS 预留 Data</p><p className="text-lg font-mono text-orange-300">{formatNumber(CS_RESERVED.data, 0)} byte</p></div>
        <label className="bg-gray-700/30 rounded-lg p-3 text-sm text-gray-300">侦测器调用接口<select value={detType} onChange={(event) => setDetType(event.target.value as typeof detType)} className="mt-1 w-full bg-gray-800 border border-gray-600 rounded px-2 py-2 text-white focus:border-orange-500 focus:outline-none">{DET_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}（基数 {option.codeBase}）</option>)}</select></label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="text-sm text-gray-300">侦测器数量<input type="number" min="0" step="1" value={counts.detectors} onChange={(event) => updateCount('detectors', event.target.value)} className="mt-1 w-full bg-gray-800 border border-gray-600 rounded px-2 py-2 text-white" /><span className="block text-xs text-gray-500 mt-1">每 80 个增加 1 个 DET 资源单元</span></label>
        {COUNT_FIELDS.map((field) => <label key={field.key} className="text-sm text-gray-300">{field.label}<input type="number" min="0" step="any" value={counts[field.key]} onChange={(event) => updateCount(field.key, event.target.value)} className="mt-1 w-full bg-gray-800 border border-gray-600 rounded px-2 py-2 text-white" /><span className="block text-xs text-gray-500 mt-1">Code {field.code} / Data {field.data}</span></label>)}
        <label className="text-sm text-gray-300">IO 模块数量<input type="number" min="0" step="1" value={counts.ioModules} onChange={(event) => updateCount('ioModules', event.target.value)} className="mt-1 w-full bg-gray-800 border border-gray-600 rounded px-2 py-2 text-white" /><span className="block text-xs text-gray-500 mt-1">每 5 个至少 1 个 PO</span></label>
        <label className="text-sm text-gray-300">通讯从站数量<input type="number" min="0" step="1" value={counts.commSlaves} onChange={(event) => updateCount('commSlaves', event.target.value)} className="mt-1 w-full bg-gray-800 border border-gray-600 rounded px-2 py-2 text-white" /><span className="block text-xs text-gray-500 mt-1">每个从站计 4 个 PO</span></label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-gray-700 rounded-lg p-4 space-y-2"><h3 className="text-sm font-medium text-white">资源计算</h3><div className="grid grid-cols-2 gap-2 text-sm"><span className="text-gray-400">设备 Code</span><span className="text-right font-mono text-gray-200">{formatNumber(values.deviceCode)} byte</span><span className="text-gray-400">设备 Data</span><span className="text-right font-mono text-gray-200">{formatNumber(values.deviceData)} byte</span><span className="text-gray-400">CFC 后 Code（+30%）</span><span className="text-right font-mono text-orange-300">{formatNumber(values.totalCode)} byte</span><span className="text-gray-400">CFC 后 Data（+40%）</span><span className="text-right font-mono text-orange-300">{formatNumber(values.totalData)} byte</span><span className="text-gray-400">核算 Code</span><span className="text-right font-mono text-gray-200">{formatNumber(values.codeKb, 0)} Kbyte</span><span className="text-gray-400">核算 Data</span><span className="text-right font-mono text-gray-200">{formatNumber(values.dataKb, 0)} Kbyte</span></div></div>
        <div className="border border-orange-500/50 bg-orange-500/10 rounded-lg p-4 space-y-3"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-medium text-orange-200">PO 估算结果</h3><button type="button" onClick={() => setShowMatrix(true)} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-orange-400/40 bg-orange-500/10 px-2 py-1.5 text-xs text-orange-100 transition-colors hover:bg-orange-500/20"><Table2 size={14} />查看数量对照表</button></div><div className="grid grid-cols-2 gap-2 text-sm"><span className="text-gray-300">Code/Data 对照 PO</span><span className="text-right font-mono text-white">{values.po.po}</span><span className="text-gray-300">数学模型参考 PO</span><span className="text-right font-mono text-white">{values.formulaPo}</span><span className="text-gray-300">IO 模块预留</span><span className="text-right font-mono text-white">{values.ioPo}</span><span className="text-gray-300">通讯从站预留</span><span className="text-right font-mono text-white">{values.commPo}</span><span className="text-gray-300">模型参考 + 额外预留</span><span className="text-right font-mono text-white">{values.modelWithExtrasPo}</span></div><div className="border-t border-orange-500/30 pt-3 flex items-baseline justify-between"><span className="text-orange-100">预估 PO 数量</span><strong className="text-3xl font-mono text-orange-300">{values.estimatedPo}</strong></div><p className="text-sm text-orange-100">建议选用：410-5H PO × {values.estimatedPo}</p><p className="text-xs text-orange-100/70">最终取矩阵 PO 与模型参考 + 额外预留 PO 中的较大值；对照档位：Code {CODE_THRESHOLDS[values.po.codeIndex].toLocaleString()} Kbyte / Data {DATA_THRESHOLDS[values.po.dataIndex].toLocaleString()} Kbyte</p><p className="text-xs text-gray-400">模型：51 × ({formatNumber(values.codeMb, 3)} + {formatNumber(values.dataMb, 3)}) − 12 ≈ {formatNumber(values.formulaPoRaw, 1)} PO</p></div>
      </div>

      <div className="bg-yellow-900/20 border border-yellow-500/40 rounded-lg p-3 text-xs text-yellow-200 space-y-1"><p className="flex items-center gap-2"><AlertTriangle size={15} />CFC 预留量存在较大误差，以上结果仅用于预估，应以实际工程编译和授权需求为准。</p>{values.po.overflow && <p>Code 或 Data 超出对照表最大 16384 Kbyte，当前按最大档位显示，结果可能低估，需人工复核授权。</p>}</div>

      {showMatrix && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowMatrix(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="po-matrix-title" className="w-[98vw] max-w-[1800px] max-h-[96vh] overflow-hidden rounded-xl border border-gray-600 bg-gray-900 p-2 shadow-2xl">
            <div className="mb-2 flex items-center justify-between gap-4">
              <h3 id="po-matrix-title" className="text-base font-semibold text-white">PO 数量对照表</h3>
              <button type="button" aria-label="关闭 PO 数量对照表" onClick={() => setShowMatrix(false)} className="rounded-md p-1.5 text-gray-400 hover:bg-gray-800 hover:text-white"><X size={18} /></button>
            </div>
            <div className="overflow-hidden rounded-md border border-gray-600 bg-white">
              <style>{PO_WORKSHEET_CSS}</style>
              <HotTable
                data={PO_WORKSHEET_DATA}
                width="100%"
                height={matrixHeight}
                rowHeaders={false}
                colHeaders={false}
                rowHeights={Math.floor(matrixHeight / 19)}
                colWidths={Math.floor(Math.min((typeof window === 'undefined' ? 1200 : window.innerWidth) * 0.94, 1730) / 19)}
                stretchH="all"
                readOnly
                cells={getPoWorksheetCellMeta}
                disableVisualSelection
                copyPaste={false}
                fillHandle={false}
                contextMenu={false}
                licenseKey="non-commercial-and-evaluation"
                className="po-workbook-table"
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
