/**
 * PLC IO表生成系统 - IO详情表生成器
 * 
 * ===== 功能说明 =====
 * 生成IO详情表Excel工作表，每个盘柜独立一个sheet：
 * - 27列详细信息（序号、站点、槽位、通道、端子、地址等）
 * - 根据PLC类型和从站类型自动计算端子命名
 * - 根据地址策略自动计算IO地址
 * - 应用单元格样式（字体、颜色、边框、合并）
 * 
 * ===== 表格列结构 =====
 * A列: 模块ID（同类型模块连续编号）
 * B列: 站点编号（B1、B2...）
 * C列: 槽位编号（西门子S1/S2...，AB RO:0/RO:1...）
 * D列: 通道编号（DI X00/X01...，DO Y00/Y01...，AI A00/A01...，AO B00/B01...）
 * E列: 电源正接点
 * F列: 电源负接点
 * G列: 信号正端子
 * H列: 信号负端子
 * I列: 组合标识（T1S1、T1S2...）
 * J列: IO地址
 * K列: 继电器编号（DO模块）
 * L-U列: 其他信息（TagName、Description、Equipment等）
 * 
 * ===== 地址生成规则 =====
 * 西门子：
 *   - DI/DO: I/Q + 字节地址 + .位地址（如I0.0、Q4.3）
 *   - AI/AO: PIW/PQW + 字地址（如PIW512、PQW544）
 * 
 * AB：
 *   - DI/DO: RO:站点:I.Data.点位 或 RO:站点:O.Data.点位
 *   - AI/AO: RO:站点:I.Ch点位Data 或 RO:站点:O.Ch点位Data
 */

import * as XLSX from 'xlsx-js-style';
import { BaseSheetGenerator } from '../base/SheetGenerator';
import type { SheetConfig, GeneratedSheet } from '../interfaces';
import { getAddressCalculator, isCommunicationModule, SlaveType, type DeviceTypeConfig } from '../../types';
import { TerminalProcessor, IOType } from '../tools/TerminalProcessor';
import type { DevicePointAllocation } from '../../types/import';
import { getDevicePriority } from '../../types/import';
import { sortIOPointsForAllocation, type ExistingSheetData, type ExistingRowData } from '../tools/IOSheetParser';
import { applyExcelCellStrikethrough } from '../tools/ExcelCellUtils';
import { IO_DETAIL_COLUMNS, IO_DETAIL_HEADERS, IO_WORKBOOK_TEMPLATE } from '../template/WorkbookTemplateContract';
import { isExcelCellNonEmpty } from '../tools/ExcelCellUtils';

function createPointKey(station: string, ioType: string, ioAddress: string): string {
  return `${station.trim()}\u0000${ioType.trim()}\u0000${ioAddress.trim()}`;
}

export class IODetailSheet extends BaseSheetGenerator {
  constructor(sheetName: string) {
    super(sheetName);
  }

  generate(config: SheetConfig): GeneratedSheet {
    const { appConfig } = config;
    const { cabinets, plcType, projectName } = appConfig;
    
    const allRows: (XLSX.CellObject | string | number)[][] = [];
    
    const headers = IO_DETAIL_HEADERS;
    
    const firstRow: (string | number)[] = new Array(IO_WORKBOOK_TEMPLATE.detailColumnCount).fill('');
    firstRow[0] = this.getName();
    firstRow[21] = 'Single  Test';
    firstRow[24] = 'Interlock  Test';
    allRows.push(firstRow);
    
    let id = 1;
    let previousIoType: string | null = null;
    
    const { slaveType } = appConfig;
    const terminalProcessor = new TerminalProcessor(plcType, slaveType);
    
    const currentSheetName = this.getName();
    
    cabinets.forEach((cabinet) => {
      if (cabinet.isCPUOnly) return;
      
      if (cabinet.name !== currentSheetName) return;
      
      cabinet.stations.forEach((station, stationIndex) => {
        const stationName = station.name || `Station#${stationIndex + 1}`;
        let terminalModuleNumber = 0;
        
        station.slots.forEach((slot) => {
          const moduleType = slot.moduleType;
          
          if (isCommunicationModule(moduleType)) return;
          
          const ioType = moduleType;
          // External terminals count I/O modules only. Slot No. still identifies the physical module.
          const terminalSlotNumber = plcType === 'siemens'
            ? ++terminalModuleNumber
            : slot.slotNumber;
          
          if (previousIoType !== ioType) {
            id = 1;
            previousIoType = ioType;
          }
          
          const moduleSize = this.getModuleSize(ioType, appConfig);
          const addressStrategy = appConfig.slaveType === 'ET200SP-HA' || appConfig.addressStrategy === 'et200sp-ha'
            ? 'et200sp-ha'
            : 'standard';
          const addressCalculator = getAddressCalculator(addressStrategy, appConfig);
          
          let currentAddress = slot.startAddress;
          
          let slotNo: string;
          if (plcType === 'siemens') {
            slotNo = `S${slot.slotNumber}`;
          } else {
            slotNo = `RO:${slot.slotNumber - 1}`;
          }
          
          const newPotentialGroup = slot.newPotentialGroup || false;
          
          const powerWirePlus = terminalProcessor.generate24V(ioType as IOType, 0, newPotentialGroup);
          const powerWireMinus = terminalProcessor.generate0V(ioType as IOType, 0, newPotentialGroup, moduleSize);
          
          allRows.push(headers);
          
          for (let pointIndex = 0; pointIndex < moduleSize; pointIndex++) {
            const row: (string | number | XLSX.CellObject)[] = new Array(IO_WORKBOOK_TEMPLATE.detailColumnCount).fill('');
            
            row[0] = id++;
            row[1] = `B${stationIndex + 1}`;
            row[2] = slotNo;
            
            if (ioType === 'DI') {
              row[3] = `X${String(pointIndex).padStart(2, '0')}`;
            } else if (ioType === 'DO') {
              row[3] = `Y${String(pointIndex).padStart(2, '0')}`;
            } else if (ioType === 'AI') {
              row[3] = `A${String(pointIndex).padStart(2, '0')}`;
            } else if (ioType === 'AO') {
              row[3] = `B${String(pointIndex).padStart(2, '0')}`;
            }
            
            row[4] = powerWirePlus;
            row[5] = powerWireMinus;
            row[IO_DETAIL_COLUMNS.stationSlot.index] = `T${stationIndex + 1}S${terminalSlotNumber}`;
            row[IO_DETAIL_COLUMNS.ioAddress.index] = this.generateIOAddress(plcType, ioType, currentAddress, pointIndex, slot.slotNumber);
            
            if (ioType === 'DO') {
              if (plcType === 'siemens') {
                row[IO_DETAIL_COLUMNS.powerNo.index] = `TB${terminalSlotNumber}-R${String(pointIndex + 1).padStart(2, '0')}`;
              } else {
                row[10] = `RY${String(pointIndex + 1).padStart(2, '0')}`;
              }
            } else {
              row[10] = 'NA';
            }
            
            row[IO_DETAIL_COLUMNS.ioType.index] = ioType;
            row[IO_DETAIL_COLUMNS.feature.index] = appConfig.defaultFeature;
            row[IO_DETAIL_COLUMNS.device.index] = appConfig.defaultDevice;
            
            if (ioType === 'DI') {
              row[6] = powerWirePlus;
              row[7] = `${row[IO_DETAIL_COLUMNS.stationSlot.index]}${row[3]}`;
            } else {
              let ptNo = row[3] as string;
              if ((ioType === 'AI' || ioType === 'AO') && ptNo.length === 3 && (ptNo.startsWith('A') || ptNo.startsWith('B'))) {
                const numPart = ptNo.substring(1);
                const num = parseInt(numPart, 10);
                ptNo = ptNo[0] + num;
              }
              row[6] = `${row[IO_DETAIL_COLUMNS.stationSlot.index]}${ptNo}+`;
              row[7] = `${row[IO_DETAIL_COLUMNS.stationSlot.index]}${ptNo}-`;
            }
            
            const excelRow = allRows.length + 1;
            const tagNameColumn = XLSX.utils.encode_col(IO_DETAIL_COLUMNS.tagName.index);
            row[IO_DETAIL_COLUMNS.tagNameLength.index] = { v: '', f: `=LENB(${tagNameColumn}${excelRow})`, t: 'n' };
            allRows.push(row);
          }
          
          if (ioType === 'DI') {
            currentAddress = addressCalculator.calculateDIAddress(currentAddress, moduleSize).next;
          } else if (ioType === 'DO') {
            currentAddress = addressCalculator.calculateDOAddress(currentAddress, moduleSize).next;
          } else if (ioType === 'AI') {
            currentAddress = addressCalculator.calculateAIAddress(currentAddress, moduleSize).next;
          } else if (ioType === 'AO') {
            currentAddress = addressCalculator.calculateAOAddress(currentAddress, moduleSize).next;
          }
        });
      });
    });
    
    const sheet = XLSX.utils.aoa_to_sheet(allRows);

    // 为整个数据区域的所有单元格添加边框样式
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    const thinBorder = {
      top: { style: 'thin', color: { rgb: 'FF000000' } },
      bottom: { style: 'thin', color: { rgb: 'FF000000' } },
      left: { style: 'thin', color: { rgb: 'FF000000' } },
      right: { style: 'thin', color: { rgb: 'FF000000' } },
    };
    const baseStyle = {
      font: { name: 'Arial', sz: 8 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: thinBorder,
    };

    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= Math.min(range.e.c, 26); c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[addr];
        if (cell) {
          // 已有值/公式的单元格：合并边框样式到现有样式
          if (cell.s) {
            cell.s.border = thinBorder;
          } else {
            cell.s = baseStyle;
          }
        } else {
          // 真空单元格：创建带样式的单元格
          sheet[addr] = { v: '', t: 's', s: baseStyle };
        }
      }
    }
    
    sheet['!cols'] = [
      { wch: 4 },  { wch: 4 }, { wch: 3.5 }, { wch: 3.5 },
      { wch: 13.5 }, { wch: 13 }, { wch: 12 }, { wch: 12 },
      { wch: 11.5 }, { wch: 11.2 }, { wch: 9 }, { wch: 4 },
      { wch: 6 }, { wch: 5 }, { wch: 40 }, { wch: 50 },
      { wch: 10 }, { wch: 35 }, { wch: 12 }, { wch: 15 },
      { wch: 8 }, { wch: 10 }, { wch: 15 }, { wch: 15 },
      { wch: 10 }, { wch: 15 }, { wch: 15 }
    ];
    
    sheet['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 20 } },
      { s: { r: 0, c: 21 }, e: { r: 0, c: 23 } },
      { s: { r: 0, c: 24 }, e: { r: 0, c: 26 } }
    ];
    
    const titleStyle = {
      font: { name: 'Arial', sz: 18, bold: true, color: { rgb: 'FF0000FF' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
    };
    
    const baseHeaderStyle = {
      font: { name: 'Arial', sz: 8, bold: true, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: true },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };
    
    const diHeaderStyle = {
      ...baseHeaderStyle,
      fill: { fgColor: { rgb: 'FFFFCC99' } },
    };
    
    const doHeaderStyle = {
      ...baseHeaderStyle,
      fill: { fgColor: { rgb: 'FFCCE5FF' } },
    };
    
    const aiHeaderStyle = {
      ...baseHeaderStyle,
      fill: { fgColor: { rgb: 'FFE6CCFF' } },
    };
    
    const aoHeaderStyle = {
      ...baseHeaderStyle,
      fill: { fgColor: { rgb: 'FFCCFFCC' } },
    };
    
    const dataStyle = {
      font: { name: 'Arial', sz: 8, bold: false, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };
    
    const dataStyleGrey = {
      ...dataStyle,
      fill: { fgColor: { rgb: 'FFBFBFBF' } },
    };
    
    const dataStyleBlue = {
      ...dataStyle,
      font: { name: 'Arial', sz: 8, bold: false, color: { rgb: 'FF0000FF' } },
    };

    const dataStyleLeft = {
      ...dataStyle,
      alignment: { horizontal: 'left' as const, vertical: 'center' as const, wrapText: false },
    };
    
    if (sheet['A1']) {
      sheet['A1'].s = titleStyle;
    }

    // 设置标题行（盘柜名）行高为普通行高的两倍
    if (!sheet['!rows']) sheet['!rows'] = [];
    sheet['!rows'][0] = { hpx: 30 };
    
    for (let row = 1; row < allRows.length; row++) {
      const firstCell = sheet[XLSX.utils.encode_cell({ r: row, c: 0 })];
      const isHeaderRow = firstCell && firstCell.v === 'ID';
      
      if (isHeaderRow) {
        if (row + 1 < allRows.length) {
          const nextRowTypeCell = sheet[XLSX.utils.encode_cell({ r: row + 1, c: IO_DETAIL_COLUMNS.ioType.index })];
          const nextRowType = nextRowTypeCell ? (nextRowTypeCell.v as string) : '';
          
          let headerRowStyle = diHeaderStyle;
          if (nextRowType === 'DI') headerRowStyle = diHeaderStyle;
          else if (nextRowType === 'DO') headerRowStyle = doHeaderStyle;
          else if (nextRowType === 'AI') headerRowStyle = aiHeaderStyle;
          else if (nextRowType === 'AO') headerRowStyle = aoHeaderStyle;
          
          for (let col = 0; col < 27; col++) {
            const cellAddr = XLSX.utils.encode_cell({ r: row, c: col });
            if (sheet[cellAddr]) {
              sheet[cellAddr].s = headerRowStyle;
            }
          }
        }
      } else {
        for (let col = 0; col < 27; col++) {
          const cellAddr = XLSX.utils.encode_cell({ r: row, c: col });
          if (sheet[cellAddr]) {
            if (col >= 4 && col <= 7) {
              sheet[cellAddr].s = dataStyleGrey;
            } else if (col === 9 || col === 10) {
              sheet[cellAddr].s = dataStyleBlue;
            } else if (col === 14 || col === 15 || col === 17) {
              // O列(TagName)、P列(Description)、R列(Equipment ID) 靠左对齐
              sheet[cellAddr].s = dataStyleLeft;
            } else {
              sheet[cellAddr].s = dataStyle;
            }
          }
        }
      }
    }
    
    const testSectionStyle = {
      font: { name: 'Arial', sz: 16, bold: false, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };
    
    const cellV1 = XLSX.utils.encode_cell({ r: 0, c: 21 });
    if (sheet[cellV1]) sheet[cellV1].s = testSectionStyle;
    
    const cellY1 = XLSX.utils.encode_cell({ r: 0, c: 24 });
    if (sheet[cellY1]) sheet[cellY1].s = testSectionStyle;
    
    const firstRowBorderStyle = {
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };
    
    for (let col = 0; col < 27; col++) {
      const cellAddr = XLSX.utils.encode_cell({ r: 0, c: col });
      if (sheet[cellAddr]) {
        if (!sheet[cellAddr].s) {
          sheet[cellAddr].s = {};
        }
        sheet[cellAddr].s.border = firstRowBorderStyle.border;
      }
    }
    
    return {
      name: this.getName(),
      sheet,
    };
  }
  
  private getModuleSize(ioType: string, config: any): number {
    switch (ioType) {
      case 'DI': return config.diModuleSize;
      case 'DO': return config.doModuleSize;
      case 'AI': return config.aiModuleSize;
      case 'AO': return config.aoModuleSize;
      default: return 32;
    }
  }
  
  /**
   * 生成IO地址
   * 
   * 西门子规则：
   *   DI/DO: I/Q + 字节地址.位地址，如 I0.0, Q0.0
   *   AI/AO: PIW/PQW + 字地址，如 PIW512, PQW512
   * 
   * AB规则（RO:站点编号:数据类型.点位）：
   *   DI: RO:X:I.Data.Y，如 RO:0:I.Data.6
   *   DO: RO:X:O.Data.Y，如 RO:0:O.Data.6
   *   AI: RO:X:I.ChYData，如 RO:7:I.Ch0Data（对应A00）
   *   AO: RO:X:O.ChYData，如 RO:8:O.Ch15Data（对应B15）
   */
  private generateIOAddress(plcType: string, ioType: string, startAddress: number, pointIndex: number, slotNumber?: number): string {
    if (plcType === 'ab') {
      // AB PLC: RO:站点编号:数据类型.点位
      // AB 的 slotNumber 从 1 开始，RO 站点编号 = slotNumber - 1。
      const stationNo = slotNumber ? slotNumber - 1 : 0;
      
      switch (ioType) {
        case 'DI':
          // DI: RO:X:I.Data.Y，如 RO:0:I.Data.6
          return `RO:${stationNo}:I.Data.${pointIndex}`;
        case 'DO':
          // DO: RO:X:O.Data.Y，如 RO:0:O.Data.6
          return `RO:${stationNo}:O.Data.${pointIndex}`;
        case 'AI':
          // AI: RO:X:I.ChYData，如 RO:7:I.Ch0Data（对应A00）
          return `RO:${stationNo}:I.Ch${pointIndex}Data`;
        case 'AO':
          // AO: RO:X:O.ChYData，如 RO:8:O.Ch15Data（对应B15）
          return `RO:${stationNo}:O.Ch${pointIndex}Data`;
        default:
          return '';
      }
    }
    
    // 西门子规则
    const letter = ioType === 'DI' ? 'I' : ioType === 'DO' ? 'Q' : ioType === 'AI' ? 'PIW' : 'PQW';
    
    if (ioType === 'DI' || ioType === 'DO') {
      const byte = startAddress + Math.floor(pointIndex / 8);
      const bit = pointIndex % 8;
      return `${letter}${byte}.${bit}`;
    } else {
      const word = startAddress + pointIndex * 2;
      return `${letter}${word}`;
    }
  }
  
  static generateAllCabinetSheets(config: SheetConfig): GeneratedSheet[] {
    const { appConfig } = config;
    const sheets: GeneratedSheet[] = [];
    
    appConfig.cabinets.forEach((cabinet) => {
      const sheetName = cabinet.name;
      const generator = new IODetailSheet(sheetName);
      const generated = generator.generate(config);
      sheets.push(generated);
    });
    
    return sheets;
  }
  
  static generateAllCabinetSheetsForAllPLCs(configs: any[]): GeneratedSheet[] {
    const sheets: GeneratedSheet[] = [];
    
    configs.forEach((config) => {
      config.cabinets.forEach((cabinet: any) => {
        if (cabinet.isCPUOnly) return;
        
        const sheetName = cabinet.name;
        const generator = new IODetailSheet(sheetName);
        const generated = generator.generate({ appConfig: config, workbook: {} as any });
        sheets.push(generated);
      });
    });
    
    return sheets;
  }

  /**
   * 把已有 IO 表中的设备列数据回写到新生成的空模板 sheet 中。
   *
   * 匹配策略：按 IO 地址（J列）在新模板中查找对应行，把旧数据的
   * O-T列（col 14-19）和 Feature列（col 12）值写回。
   * 写回后 injectDeviceData 的 isRowOccupied 检查能识别这些行为已占用，
   * 新设备点位会写入真正的空位而非覆盖旧数据。
   *
   * 未匹配到的旧数据行（如新模板已删除对应模块）将被跳过。
   */
  static restoreExistingData(
    sheets: GeneratedSheet[],
    existingData: ExistingSheetData,
  ): GeneratedSheet[] {
    return sheets.map((sheet) => {
      const existingRows = existingData[sheet.name];
      if (!existingRows || existingRows.length === 0) {
        return sheet;
      }

      const newSheet = { ...sheet, sheet: { ...sheet.sheet } };

      // 使用 STATION/SLOT + TYPE + IO地址 唯一定位点位。
      const range = XLSX.utils.decode_range(newSheet.sheet['!ref'] || 'A1');
      const pointToRow = new Map<string, number>();
      const pointRowsByTypeAndAddress = new Map<string, number[]>();
      for (let r = range.s.r; r <= range.e.r; r++) {
        const stationCell = newSheet.sheet[XLSX.utils.encode_cell({ r, c: IO_DETAIL_COLUMNS.stationSlot.index })];
        const typeCell = newSheet.sheet[XLSX.utils.encode_cell({ r, c: IO_DETAIL_COLUMNS.ioType.index })];
        const addrCell = newSheet.sheet[XLSX.utils.encode_cell({ r, c: IO_DETAIL_COLUMNS.ioAddress.index })];
        const stationValue = stationCell?.v;
        const typeValue = typeCell?.v;
        const addrValue = addrCell?.v;
        if (stationValue && typeValue && ['DI', 'DO', 'AI', 'AO'].includes(String(typeValue)) && addrValue) {
          const key = createPointKey(String(stationValue), String(typeValue), String(addrValue));
          if (pointToRow.has(key)) {
            throw new Error(`盘柜“${sheet.name}”的新模块配置存在重复点位：${String(stationValue)} / ${String(typeValue)} / ${String(addrValue)}`);
          }
          pointToRow.set(key, r);
          const addressKey = `${String(typeValue).trim().toUpperCase()}\u0000${String(addrValue).trim().toUpperCase()}`;
          const matchingRows = pointRowsByTypeAndAddress.get(addressKey) || [];
          matchingRows.push(r);
          pointRowsByTypeAndAddress.set(addressKey, matchingRows);
        }
      }

      // 把旧数据按 IO 地址匹配写回
      const restoredKeys = new Set<string>();
      existingRows.forEach((rowData: ExistingRowData) => {
        const key = createPointKey(rowData.station, rowData.ioType, rowData.ioAddress);
        if (restoredKeys.has(key)) {
          throw new Error(`盘柜“${sheet.name}”的旧表存在重复点位：${rowData.station} / ${rowData.ioType} / ${rowData.ioAddress}`);
        }
        restoredKeys.add(key);
        let targetRow = pointToRow.get(key);
        if (targetRow === undefined) {
          const addressKey = `${rowData.ioType.trim().toUpperCase()}\u0000${rowData.ioAddress.trim().toUpperCase()}`;
          const matchingRows = pointRowsByTypeAndAddress.get(addressKey) || [];
          if (matchingRows.length === 1) targetRow = matchingRows[0];
          if (matchingRows.length > 1) {
            throw new Error(`盘柜“${sheet.name}”的旧点位仅按类型和地址匹配到多个新模块：${rowData.station} / ${rowData.ioType} / ${rowData.ioAddress}`);
          }
        }
        if (targetRow === undefined) {
          throw new Error(`盘柜“${sheet.name}”的旧点位无法在当前模块配置中定位：${rowData.station} / ${rowData.ioType} / ${rowData.ioAddress}`);
        }

        // 写回 O-T 列设备数据
        rowData.colValues.forEach(({ col, value, cell }) => {
          const cellRef = XLSX.utils.encode_cell({ r: targetRow, c: col });
          if (cell) {
            const targetCell = newSheet.sheet[cellRef];
            newSheet.sheet[cellRef] = {
              ...(targetCell || {}),
              ...cell,
              s: cell.s ? {
                ...cell.s,
                font: cell.s.font ? { ...cell.s.font } : cell.s.font,
                fill: cell.s.fill ? { ...cell.s.fill } : cell.s.fill,
              } : targetCell?.s,
            };
            return;
          }
          const existingCell = newSheet.sheet[cellRef];
          if (existingCell) {
            existingCell.v = value;
            existingCell.t = 's';
          } else {
            newSheet.sheet[cellRef] = { v: value, t: 's' };
          }
        });

        if (rowData.cancelled) {
          for (let col = IO_DETAIL_COLUMNS.tagName.index; col <= IO_DETAIL_COLUMNS.location.index; col++) {
            const cellRef = XLSX.utils.encode_cell({ r: targetRow, c: col });
            const targetCell = newSheet.sheet[cellRef] || { v: '', t: 's' as const };
            applyExcelCellStrikethrough(targetCell);
            newSheet.sheet[cellRef] = targetCell;
          }
        }

        // 写回 Feature 列（M列, col 12），如 NC 标记
        if (rowData.feature) {
          const featureRef = XLSX.utils.encode_cell({ r: targetRow, c: IO_DETAIL_COLUMNS.feature.index });
          const featureCell = newSheet.sheet[featureRef];
          const featureStyle = rowData.feature === 'NC' ? { fill: { fgColor: { rgb: 'FFCC99FF' } } } : {};
          if (featureCell) {
            featureCell.v = rowData.feature;
            featureCell.t = 's';
            featureCell.s = { ...featureCell.s, ...featureStyle };
          } else {
            newSheet.sheet[featureRef] = {
              v: rowData.feature,
              t: 's',
              s: {
                font: { name: 'Arial', sz: 8 },
                alignment: { horizontal: 'center' as const, vertical: 'center' as const },
                border: {
                  top: { style: 'thin', color: { rgb: 'FF000000' } },
                  bottom: { style: 'thin', color: { rgb: 'FF000000' } },
                  left: { style: 'thin', color: { rgb: 'FF000000' } },
                  right: { style: 'thin', color: { rgb: 'FF000000' } },
                },
                ...featureStyle,
              },
            };
          }
        }
      });

      return newSheet;
    });
  }

  static injectDeviceData(
    sheets: GeneratedSheet[],
    allocations: DevicePointAllocation[],
    deviceTypes?: DeviceTypeConfig[],
  ): GeneratedSheet[] {
    const cabinetAllocations = allocations.reduce((acc, alloc) => {
      if (!acc[alloc.cabinetName]) acc[alloc.cabinetName] = [];
      acc[alloc.cabinetName].push(alloc);
      return acc;
    }, {} as Record<string, DevicePointAllocation[]>);

    const expectedWriteCount = allocations.reduce(
      (sum, allocation) => sum + allocation.endPoint - allocation.startPoint + 1,
      0,
    );
    let actualWriteCount = 0;

    const result = sheets.map((sheet) => {
      const sheetAllocations = cabinetAllocations[sheet.name];
      if (!sheetAllocations || sheetAllocations.length === 0) {
        return sheet;
      }

      const newSheet = { ...sheet, sheet: { ...sheet.sheet } };
      const ioTypeAllocations = sheetAllocations.reduce((acc, alloc) => {
        if (!acc[alloc.ioType]) acc[alloc.ioType] = [];
        acc[alloc.ioType].push(alloc);
        return acc;
      }, {} as Record<string, DevicePointAllocation[]>);

      const ioPointsByType: Record<string, { row: number; ioAddress: string; station: string }[]> = {
        DI: [],
        DO: [],
        AO: [],
        AI: [],
      };

      const range = XLSX.utils.decode_range(newSheet.sheet['!ref'] || 'A1');
      for (let r = range.s.r; r <= range.e.r; r++) {
        const typeCell = XLSX.utils.encode_cell({ r, c: IO_DETAIL_COLUMNS.ioType.index });
        const ioCell = XLSX.utils.encode_cell({ r, c: IO_DETAIL_COLUMNS.ioAddress.index });
        const stationCell = XLSX.utils.encode_cell({ r, c: IO_DETAIL_COLUMNS.stationSlot.index });
        const typeValue = newSheet.sheet[typeCell]?.v;
        const ioValue = newSheet.sheet[ioCell]?.v;
        const stationValue = newSheet.sheet[stationCell]?.v || '';

        if (typeValue && ['DI', 'DO', 'AI', 'AO'].includes(typeValue) && ioValue) {
          ioPointsByType[typeValue].push({ row: r, ioAddress: ioValue, station: String(stationValue).trim() });
        }
      }

      ['DI', 'DO', 'AI', 'AO'].forEach((ioType) => {
        const allPoints = ioPointsByType[ioType];
        let typeAllocations = ioTypeAllocations[ioType];
        if (!allPoints || !typeAllocations) return;

        // 按模板中的槽位和行顺序分组，与旧表占用索引使用同一规则。
        const pointsByStation: Record<string, { row: number; ioAddress: string; station: string }[]> = {};
        const globalPoints = sortIOPointsForAllocation(allPoints);
        const stationOrder: string[] = [];
        globalPoints.forEach((p) => {
          if (!pointsByStation[p.station]) {
            pointsByStation[p.station] = [];
            stationOrder.push(p.station);
          }
          pointsByStation[p.station].push(p);
        });

        // 按设备类型优先级排序
        // 同 DeviceInfoImporter.getDynamicPriorityMap：需把 aliases 也映射进来，
        // 否则别名设备（GC/GR/BSGS/BSGR）匹配不到优先级会回退到 999 排到最后
        const priorityMap: Record<string, number> = {};
        if (deviceTypes) {
          deviceTypes.forEach((dt, idx) => {
            priorityMap[dt.name] = idx;
            dt.aliases.forEach((alias) => { priorityMap[alias] = idx; });
          });
        }
        typeAllocations = [...typeAllocations].sort((a, b) => {
          const priorityA = getDevicePriority(a.device.deviceType, priorityMap);
          const priorityB = getDevicePriority(b.device.deviceType, priorityMap);
          if (priorityA !== priorityB) return priorityA - priorityB;
          return a.startPoint - b.startPoint;
        });

        // 记录每个 station/slot 已被写入的行号集合，避免覆写
        const usedRows = new Set<number>();

        // O:T 任一业务单元格非空即为占用，禁止覆盖部分填写的数据行。
        const isRowOccupied = (row: number): boolean => {
          for (let col = IO_DETAIL_COLUMNS.tagName.index; col <= IO_DETAIL_COLUMNS.remark.index; col++) {
            const cell = newSheet.sheet[XLSX.utils.encode_cell({ r: row, c: col })];
            if (isExcelCellNonEmpty(cell)) return true;
          }
          return false;
        };

        // 在指定 station/slot 中找到第一个空行
        const findEmptyRow = (station: string): { row: number; ioAddress: string; station: string } | undefined => {
          const stationPoints = pointsByStation[station];
          if (!stationPoints) return undefined;
          return stationPoints.find((p) => !usedRows.has(p.row) && !isRowOccupied(p.row));
        };

        // 按优先级排序写入（EMO 优先，其他设备按优先级排后）
        typeAllocations.forEach((alloc) => {
          const pointCount = alloc.endPoint - alloc.startPoint + 1;

          // 确定 EMO_NO 的目标 slot：跳到下一个 DI slot
          let searchStation: string | null = null;
          if (alloc.emoNo) {
            // 用 startPoint 找到当前所在的 slot，然后跳到下一个
            const refPoint = globalPoints[alloc.startPoint];
            if (refPoint) {
              const currentIdx = stationOrder.indexOf(refPoint.station);
              if (currentIdx >= 0 && currentIdx < stationOrder.length - 1) {
                searchStation = stationOrder[currentIdx + 1];
              }
            }
            if (!searchStation) searchStation = stationOrder[stationOrder.length - 1];
          }

          for (let n = 0; n < pointCount; n++) {
            let targetPoint: { row: number; ioAddress: string; station: string } | undefined;

            if (searchStation) {
              // EMO_NO：在目标 slot 中找空行
              targetPoint = findEmptyRow(searchStation);
            } else {
              // 普通设备：在 startPoint 对应的 slot 中找空行
              const refPoint = globalPoints[alloc.startPoint + n];
              if (refPoint) {
                targetPoint = findEmptyRow(refPoint.station);
                // 如果当前 slot 满了，溢出到下一个 slot
                if (!targetPoint) {
                  const currentIdx = stationOrder.indexOf(refPoint.station);
                  for (let s = currentIdx + 1; s < stationOrder.length; s++) {
                    targetPoint = findEmptyRow(stationOrder[s]);
                    if (targetPoint) break;
                  }
                }
              }
            }

            if (!targetPoint) {
              throw new Error(`盘柜“${sheet.name}”的 ${ioType} 空余点位不足，计划点位未能全部写入`);
            }
            usedRows.add(targetPoint.row);
            actualWriteCount++;

            const device = alloc.device;

            const fields: { col: number; value: string }[] = [
              { col: IO_DETAIL_COLUMNS.tagName.index, value: device.TagName },
              { col: IO_DETAIL_COLUMNS.description.index, value: device.comment },
              { col: IO_DETAIL_COLUMNS.equipment.index, value: device.deviceType },
              { col: IO_DETAIL_COLUMNS.equipmentId.index, value: device.name },
              { col: IO_DETAIL_COLUMNS.location.index, value: device.location },
              { col: IO_DETAIL_COLUMNS.remark.index, value: device.remark },
            ];

            fields.forEach(({ col, value }) => {
              if (!value) return;
              const cellRef = XLSX.utils.encode_cell({ r: targetPoint!.row, c: col });
              const existingCell = newSheet.sheet[cellRef];
              if (existingCell) {
                existingCell.v = value;
                existingCell.t = 's';
              } else {
                newSheet.sheet[cellRef] = { v: value, t: 's' };
              }
            });

            // VMB 扩充口气动阀 AEXP 点位：TagName-SCADA 列高亮黄色
            if (alloc.isExpansionValve) {
              const tagNameCellRef = XLSX.utils.encode_cell({ r: targetPoint!.row, c: IO_DETAIL_COLUMNS.tagName.index });
              const tagNameCell = newSheet.sheet[tagNameCellRef];
              const expansionValveFill = { fill: { fgColor: { rgb: 'FFFFFF00' } } };
              if (tagNameCell) {
                tagNameCell.s = { ...tagNameCell.s, ...expansionValveFill };
              } else {
                newSheet.sheet[tagNameCellRef] = {
                  v: '',
                  t: 's',
                  s: {
                    font: { name: 'Arial', sz: 8 },
                    alignment: { horizontal: 'center' as const, vertical: 'center' as const },
                    border: {
                      top: { style: 'thin', color: { rgb: 'FF000000' } },
                      bottom: { style: 'thin', color: { rgb: 'FF000000' } },
                      left: { style: 'thin', color: { rgb: 'FF000000' } },
                      right: { style: 'thin', color: { rgb: 'FF000000' } },
                    },
                    ...expansionValveFill,
                  },
                };
              }
            }

            // NC触点判断
            if (alloc.ioType === 'DO') {
              const ncDeviceTypes = ['Gas Cabinet', 'GC', 'GR', 'BSGS', 'BSGR', 'VDB', 'VDP', 'VMB', 'VMP'];
              const shouldSetNC = ncDeviceTypes.includes(device.deviceType) || alloc.isNC === true;
              if (shouldSetNC) {
                const featureCellRef = XLSX.utils.encode_cell({ r: targetPoint!.row, c: IO_DETAIL_COLUMNS.feature.index });
                const featureCell = newSheet.sheet[featureCellRef];
                if (featureCell) {
                  featureCell.v = 'NC';
                  featureCell.t = 's';
                  featureCell.s = {
                    ...featureCell.s,
                    fill: { fgColor: { rgb: 'FFCC99FF' } },
                  };
                } else {
                  newSheet.sheet[featureCellRef] = { v: 'NC', t: 's', s: {
                    font: { name: 'Arial', sz: 8 },
                    alignment: { horizontal: 'center' as const, vertical: 'center' as const },
                    fill: { fgColor: { rgb: 'FFCC99FF' } },
                    border: {
                      top: { style: 'thin', color: { rgb: 'FF000000' } },
                      bottom: { style: 'thin', color: { rgb: 'FF000000' } },
                      left: { style: 'thin', color: { rgb: 'FF000000' } },
                      right: { style: 'thin', color: { rgb: 'FF000000' } },
                    },
                  }};
                }
              }
            }
          }
        });
      });

      return newSheet;
    });

    if (actualWriteCount !== expectedWriteCount) {
      throw new Error(`点位写入不完整：计划写入 ${expectedWriteCount} 点，实际写入 ${actualWriteCount} 点，已中止导出`);
    }
    return result;
  }
}
