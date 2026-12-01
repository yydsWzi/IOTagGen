import React, { useState, useRef } from 'react';
import { Upload, X, AlertCircle, CheckCircle } from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import { validateIOTypeAndAddress } from '../export/tools/IOTypeParser';
import { isIODetailHeaderRow } from '../export/template/WorkbookTemplateContract';
import { BusyInteractionGuard, waitForBusyGuardPaint } from './BusyInteractionGuard';

export interface ImportedIODetail {
  sheetName: string;
  cabinetName: string;
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  ioAddress: string;
  tagName: string;
  description: string;
  equipmentType: string;
  equipmentId: string;
  location: string;
  feature: string;
  device: string;
}

interface Props {
  onIODetailsImported: (details: ImportedIODetail[]) => void;
}

export const IODetailImporter: React.FC<Props> = ({ onIODetailsImported }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string>('');
  const [importedCount, setImportedCount] = useState(0);
  const [importedSheets, setImportedSheets] = useState<string[]>([]);
  const [fileName, setFileName] = useState('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsLoading(true);
    setError('');
    setImportedCount(0);
    setImportedSheets([]);
    setFileName(file.name);
    await waitForBusyGuardPaint();

    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array' });

      const allDetails: ImportedIODetail[] = [];
      const sheetNames: string[] = [];
      const validationErrors: string[] = [];

      // Parse all sheets (each sheet = one cabinet)
      for (const sheetName of workbook.SheetNames) {
        const ws = workbook.Sheets[sheetName];
        if (!ws || !ws['!ref']) continue;

        // Skip non-IO detail sheets (like Config, Instructions, etc.)
        // IO detail sheets have typical IO addresses like I0.0, Q0.0, PIW0, etc.
        const range = XLSX.utils.decode_range(ws['!ref']);

        // Find header row (look for "IO Address" or similar in first few rows)
        let headerRow = -1;
        let tagNameCol = -1;
        let descCol = -1;
        let equipTypeCol = -1;
        let equipIdCol = -1;
        let locationCol = -1;
        let ioAddrCol = -1;
        let featureCol = -1;
        let deviceCol = -1;
        let ioTypeCol = -1;

        for (let r = range.s.r; r <= Math.min(range.s.r + 10, range.e.r); r++) {
          for (let c = range.s.c; c <= range.e.c; c++) {
            const cell = ws[XLSX.utils.encode_cell({ r, c })];
            const val = cell?.v?.toString().toLowerCase().trim() || '';
            if (val === 'tagname-scada' || val === 'tagname') tagNameCol = c;
            if (val === 'description' || val === '设备注释') descCol = c;
            if (val === 'equipment type' || val === '设备类型') equipTypeCol = c;
            if (val === 'equipment id' || val === '设备id' || val === '设备编号') equipIdCol = c;
            if (val === 'location' || val === '位置') locationCol = c;
            if (val === 'io address' || val === 'io地址' || val === '点位地址') ioAddrCol = c;
            if (val === 'feature' || val === '功能') featureCol = c;
            if (val === 'device' || val === '设备') deviceCol = c;
            if (val === 'io type' || val === 'io类型' || val === '类型') ioTypeCol = c;
          }
          if (tagNameCol >= 0 || ioAddrCol >= 0) {
            headerRow = r;
            break;
          }
        }

        if (headerRow < 0) continue;

        // If specific columns not found, use fallback column indices based on IO table structure
        if (tagNameCol < 0) tagNameCol = 14; // O列
        if (descCol < 0) descCol = 15;       // P列
        if (equipTypeCol < 0) equipTypeCol = 16; // Q列
        if (equipIdCol < 0) equipIdCol = 17;   // R列
        if (locationCol < 0) locationCol = 18;  // S列
        if (ioAddrCol < 0) ioAddrCol = 9;      // J列
        if (featureCol < 0) featureCol = 12;    // M列
        if (deviceCol < 0) deviceCol = 13;      // N列
        if (ioTypeCol < 0) ioTypeCol = 11;      // L列

        const detailsBeforeSheet = allDetails.length;

        // Parse data rows
        for (let r = headerRow + 1; r <= range.e.r; r++) {
          if (isIODetailHeaderRow(ws, r)) continue;
          const tagName = ws[XLSX.utils.encode_cell({ r, c: tagNameCol })];
          if (!tagName || !tagName.v) continue;

          const ioAddr = ws[XLSX.utils.encode_cell({ r, c: ioAddrCol })];
          const ioTypeCell = ws[XLSX.utils.encode_cell({ r, c: ioTypeCol })];
          const desc = ws[XLSX.utils.encode_cell({ r, c: descCol })];
          const equipType = ws[XLSX.utils.encode_cell({ r, c: equipTypeCol })];
          const equipId = ws[XLSX.utils.encode_cell({ r, c: equipIdCol })];
          const loc = ws[XLSX.utils.encode_cell({ r, c: locationCol })];
          const feat = ws[XLSX.utils.encode_cell({ r, c: featureCol })];
          const dev = ws[XLSX.utils.encode_cell({ r, c: deviceCol })];

          const ioTypeResult = validateIOTypeAndAddress(ioTypeCell?.v, ioAddr?.v);
          if (!ioTypeResult.valid || !ioTypeResult.ioType) {
            validationErrors.push(`${sheetName} 第 ${r + 1} 行：${ioTypeResult.error}`);
            continue;
          }

          allDetails.push({
            sheetName,
            cabinetName: sheetName,
            ioType: ioTypeResult.ioType,
            ioAddress: ioAddr?.v?.toString() || '',
            tagName: tagName.v?.toString() || '',
            description: desc?.v?.toString() || '',
            equipmentType: equipType?.v?.toString() || '',
            equipmentId: equipId?.v?.toString() || '',
            location: loc?.v?.toString() || '',
            feature: feat?.v?.toString() || '',
            device: dev?.v?.toString() || '',
          });
        }

        if (allDetails.length > detailsBeforeSheet) {
          sheetNames.push(sheetName);
        }
      }

      if (validationErrors.length > 0) {
        const preview = validationErrors.slice(0, 20).join('\n');
        const remaining = validationErrors.length > 20
          ? `\n另有 ${validationErrors.length - 20} 条错误未显示。`
          : '';
        throw new Error(`L列 IO Type 与J列 IO Address 校验失败，请修改后重新导入：\n${preview}${remaining}`);
      }

      if (allDetails.length === 0) {
        setError('未找到有效的IO详情数据，请确认导入的是IO表生成的Excel文件');
      } else {
        setImportedCount(allDetails.length);
        setImportedSheets(sheetNames);
        onIODetailsImported(allDetails);
      }
    } catch (err) {
      setError('文件解析失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsLoading(false);
    }
  };

  const clearImport = () => {
    setImportedCount(0);
    setImportedSheets([]);
    setFileName('');
    setError('');
    onIODetailsImported([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <BusyInteractionGuard active={isLoading} />
      <h3 className="text-white font-bold text-lg flex items-center gap-2 mb-4">
        <span className="text-orange-500">●</span>
        IO详情表导入
      </h3>

      <div className="space-y-3 text-sm">
        <div className="text-gray-400">
          <p className="mb-2">● 导入IO表生成的Excel文件，提取设备IO信息</p>
          <p>● 将根据IO详情数据生成信号拉线表</p>
        </div>

        {/* File input */}
        <div className="border-2 border-dashed border-gray-600 rounded-lg p-4 hover:border-orange-500 transition-colors">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFileChange}
            className="hidden"
          />
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 text-orange-400">
              <div className="animate-spin h-5 w-5 border-2 border-orange-400 border-t-transparent rounded-full"></div>
              <span>解析中...</span>
            </div>
          ) : importedCount > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-green-400">
                <CheckCircle size={16} />
                <span className="font-medium">{fileName}</span>
              </div>
              <div className="text-gray-300">
                已解析 {importedCount} 个IO点位，来自 {importedSheets.length} 个盘柜
              </div>
              <div className="flex flex-wrap gap-1">
                {importedSheets.map((name) => (
                  <span key={name} className="px-2 py-0.5 bg-green-800 text-green-300 rounded text-xs">
                    {name}
                  </span>
                ))}
              </div>
              <button
                onClick={clearImport}
                className="mt-2 flex items-center gap-1 text-gray-400 hover:text-red-400 transition-colors"
              >
                <X size={14} />
                <span>清除</span>
              </button>
            </div>
          ) : (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 text-gray-400 hover:text-orange-400 transition-colors"
            >
              <Upload size={20} />
              <span>点击选择IO表Excel文件</span>
            </button>
          )}
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-start gap-2 p-3 bg-red-900/30 rounded-lg">
            <AlertCircle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
            <span className="text-red-400 text-sm">{error}</span>
          </div>
        )}
      </div>
    </div>
  );
};
