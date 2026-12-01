/**
 * PLC IO表生成系统 - Config表生成器
 * 
 * ===== 功能说明 =====
 * 生成Config配置表Excel工作表：
 * - 显示PLC模块配置概览
 * - 包含盘柜名称、站点编号、槽位号、模块类型、地址等信息
 * - 支持合并单元格（盘柜名称合并）
 * - 应用单元格样式（字体、颜色、边框）
 * 
 * ===== 表格列结构 =====
 * A列: 盘柜名称（合并显示）
 * B列: 站点编号
 * C列: 槽位编号（Slot NO.）
 * D列: 起始地址（start address）
 * E列: 模块类型（Module Type）
 * F列: 结束地址（end address）
 * 
 * ===== 特殊处理 =====
 * - CPU盘柜不显示在Config表中
 * - IM模块不显示地址（显示为--）
 * - ET200SP HA的DO/AO模块显示双地址（Q区和I区）
 * - 盘柜之间有空行分隔
 */

import * as XLSX from 'xlsx-js-style';
import { BaseSheetGenerator } from '../base/SheetGenerator';
import type { SheetConfig, GeneratedSheet } from '../interfaces';
import { IO_WORKBOOK_TEMPLATE } from '../template/WorkbookTemplateContract';
import { formatConfigPlcTitle, getCommunicationCellValue, getValidatedStationCommunication } from '../tools/StationCommunication';
import { isCommunicationModule } from '../../types';
import type { PLCConfig } from '../../types';

export class ConfigSheet extends BaseSheetGenerator {
  constructor() {
    super(IO_WORKBOOK_TEMPLATE.fixedSheets[1]);
  }

  private validateHAInterfaceCount(config: any): void {
    const isET200SPHA = config.slaveType === 'ET200SP-HA' || config.addressStrategy === 'et200sp-ha';
    if (!isET200SPHA) return;

    for (const cabinet of config.cabinets) {
      for (const station of cabinet.stations) {
        const interfaceCount = station.slots.filter((slot: any) => slot.moduleType === 'IM').length;
        if (interfaceCount > 2) {
          throw new Error(`ET200SP HA 站点 ${station.name}（${cabinet.name}）配置了 ${interfaceCount} 个 IM，冗余接口最多为 2 个。`);
        }
      }
    }
  }

  private getDisplayModuleType(station: any, slot: any, slotIndex: number): string {
    if (isCommunicationModule(slot.moduleType)) {
      return slot.moduleType;
    }
    const moduleBaseType = slot.moduleType;
    const count = station.slots.slice(0, slotIndex + 1).filter((s: any) => {
      return !isCommunicationModule(s.moduleType) && s.moduleType === moduleBaseType;
    }).length;
    return `${moduleBaseType}-${String(count).padStart(2, '0')}`;
  }

  private getDisplaySlotNumber(slot: any): string {
    return String(slot.slotNumber);
  }

  generate(config: SheetConfig): GeneratedSheet {
    const { appConfig, plcIndex = 0 } = config;
    this.validateHAInterfaceCount(appConfig);
    const { cabinets, addressStrategy } = appConfig;
    const isET200SPHA = appConfig.slaveType === 'ET200SP-HA' || addressStrategy === 'et200sp-ha';
    const communication = getValidatedStationCommunication(appConfig);
    const configColumns = IO_WORKBOOK_TEMPLATE.configColumns;

    const filteredCabinets = cabinets.filter(c => !c.isCPUOnly);

    const maxSlots = filteredCabinets.length > 0
      ? Math.max(...filteredCabinets.map(c => c.stations.length > 0 ? Math.max(...c.stations.map(s => s.slots.length)) : 0))
      : 0;
    const maxCols = maxSlots + 2;

    let totalRows = 1;
    if (plcIndex > 0) {
      totalRows += 5;
    }
    filteredCabinets.forEach(cabinet => {
      totalRows += 1;
      cabinet.stations.forEach(() => {
        totalRows += 6;
      });
    });

    const worksheetData: { v: any; s?: any; t?: XLSX.ExcelDataType }[][] = [];
    for (let i = 0; i < totalRows; i++) {
      worksheetData.push(new Array(maxCols).fill(null).map(() => ({ v: '' })));
    }

    const titleStyle = {
      fill: { fgColor: { rgb: 'FF1E4D8C' } },
      font: { bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const locationStyle = {
      fill: { fgColor: { rgb: 'FFC0C0C0' } },
      font: { bold: false, color: { rgb: 'FF333333' }, sz: 11 },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const headerStyle = {
      fill: { fgColor: { rgb: 'FFD9E1F2' } },
      font: { bold: true, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const slotNoDataStyle = {
      fill: { fgColor: { rgb: 'FFC0C0C0' } },
      font: { bold: false, color: { rgb: 'FF333333' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const addressDataStyle = {
      fill: { fgColor: { rgb: 'FFEDF2F7' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const endAddressDataStyle = {
      fill: { fgColor: { rgb: 'FFEDF2F7' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const newPotentialGroupStartStyle = {
      fill: { fgColor: { rgb: 'FF90EE90' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const newPotentialGroupEndStyle = {
      fill: { fgColor: { rgb: 'FF90EE90' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const imModuleStyle = {
      fill: { fgColor: { rgb: 'FFD2691E' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const diModuleStyle = {
      fill: { fgColor: { rgb: 'FFFFA500' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const doModuleStyle = {
      fill: { fgColor: { rgb: 'FFADD8E6' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const aiModuleStyle = {
      fill: { fgColor: { rgb: 'FFDFD0E8' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const aoModuleStyle = {
      fill: { fgColor: { rgb: 'FF8BA88B' } },
      font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const getModuleStyle = (moduleType: string) => {
      if (isCommunicationModule(moduleType) || moduleType.startsWith('IM-')) {
        return imModuleStyle;
      } else if (moduleType.startsWith('DI-')) {
        return diModuleStyle;
      } else if (moduleType.startsWith('DO-')) {
        return doModuleStyle;
      } else if (moduleType.startsWith('AI-')) {
        return aiModuleStyle;
      } else if (moduleType.startsWith('AO-')) {
        return aoModuleStyle;
      }
      return addressDataStyle;
    };

    const noBorderStyle = {};

    const headerRowStyle = {
      fill: { fgColor: { rgb: 'FF4A4A4A' } },
      font: { bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const headerRowNoBorderStyle = {
      fill: { fgColor: { rgb: 'FF4A4A4A' } },
      font: { bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
    };

    let stationCounter = 0;
    let currentRow = 0;
    const titleRows: { row: number; cols: number }[] = [];

    if (plcIndex > 0) {
      for (let i = 0; i < 5; i++) {
        currentRow++;
      }
    }

    worksheetData[currentRow][0] = { v: 'NAME', s: headerRowStyle };
    worksheetData[currentRow][1] = { v: formatConfigPlcTitle(appConfig), s: headerRowStyle };
    for (let i = 2; i < maxCols; i++) {
      worksheetData[currentRow][i] = { v: '', s: headerRowNoBorderStyle };
    }
    currentRow++;

    filteredCabinets.forEach((cabinet: any) => {
      const startRow = currentRow;
      const stationCount = cabinet.stations.length;
      const cabinetRows = 1 + stationCount * 6;
      titleRows.push({ row: currentRow, cols: cabinetRows });
      const cabinetMaxSlots = cabinet.stations.length > 0 ? Math.max(...cabinet.stations.map((s: any) => s.slots.length)) : 0;

      worksheetData[currentRow][0] = { v: cabinet.name, s: titleStyle };
      worksheetData[currentRow][1] = { v: `位置：${cabinet.location}`, s: locationStyle };
      for (let i = 2; i < 2 + cabinetMaxSlots; i++) {
        worksheetData[currentRow][i] = { v: '', s: locationStyle };
      }
      for (let i = 2 + cabinetMaxSlots; i < maxCols; i++) {
        worksheetData[currentRow][i] = { v: '', s: noBorderStyle };
      }
      currentRow++;

      cabinet.stations.forEach((station: any) => {
        stationCounter++;
        worksheetData[currentRow][0] = { v: '', s: noBorderStyle };
        worksheetData[currentRow][1] = { v: `Station#${stationCounter}`, s: headerStyle };
        for (let i = 2; i < maxCols; i++) {
          worksheetData[currentRow][i] = { v: '', s: noBorderStyle };
        }
        currentRow++;

        worksheetData[currentRow][0] = { v: '', s: noBorderStyle };
        worksheetData[currentRow][1] = { v: 'Slot NO.', s: headerStyle };
        station.slots.forEach((slot: any, slotIndex: number) => {
          worksheetData[currentRow][2 + slotIndex] = { v: this.getDisplaySlotNumber(slot), s: slotNoDataStyle };
        });
        for (let i = 2 + station.slots.length; i < maxCols; i++) {
          worksheetData[currentRow][i] = { v: '', s: noBorderStyle };
        }
        currentRow++;

        worksheetData[currentRow][0] = { v: '', s: noBorderStyle };
        worksheetData[currentRow][1] = { v: 'start address', s: headerStyle };
        station.slots.forEach((slot: any, slotIndex: number) => {
          const isNewPotentialGroup = appConfig.plcType === 'siemens' && slot.newPotentialGroup && !isCommunicationModule(slot.moduleType);
          const style = isNewPotentialGroup ? newPotentialGroupStartStyle : addressDataStyle;
          let addressValue = isCommunicationModule(slot.moduleType) ? '--' : slot.startAddress;
          
          if (isET200SPHA && (slot.moduleType === 'DO' || slot.moduleType === 'AO')) {
            addressValue = isCommunicationModule(slot.moduleType) ? '--' : `${slot.startAddress}/${slot.iStartAddress}`;
          }
          
          worksheetData[currentRow][2 + slotIndex] = { v: addressValue, s: style };
        });
        for (let i = 2 + station.slots.length; i < maxCols; i++) {
          worksheetData[currentRow][i] = { v: '', s: noBorderStyle };
        }
        currentRow++;

        worksheetData[currentRow][0] = { v: '', s: noBorderStyle };
        worksheetData[currentRow][1] = { v: 'Module Type', s: headerStyle };
        station.slots.forEach((slot: any, slotIndex: number) => {
          const moduleType = this.getDisplayModuleType(station, slot, slotIndex);
          worksheetData[currentRow][2 + slotIndex] = { v: moduleType, s: getModuleStyle(moduleType) };
        });
        for (let i = 2 + station.slots.length; i < maxCols; i++) {
          worksheetData[currentRow][i] = { v: '', s: noBorderStyle };
        }
        currentRow++;

        worksheetData[currentRow][0] = { v: '', s: noBorderStyle };
        worksheetData[currentRow][1] = { v: 'end address', s: headerStyle };
        station.slots.forEach((slot: any, slotIndex: number) => {
          const isNewPotentialGroup = appConfig.plcType === 'siemens' && slot.newPotentialGroup && !isCommunicationModule(slot.moduleType);
          const style = isNewPotentialGroup ? newPotentialGroupEndStyle : endAddressDataStyle;
          let addressValue = isCommunicationModule(slot.moduleType) ? '--' : slot.endAddress;
          
          if (isET200SPHA && (slot.moduleType === 'DO' || slot.moduleType === 'AO')) {
            // DO地址I区结束 = Q区起始地址 + 点数 / 8 - 1
            // DO地址Q区结束 = I区起始地址 + 点数 / 8 - 1
            // AO地址I区结束 = I区起始地址（无偏移）
            // AO地址Q区结束 = Q区起始地址 + 点数 * 2 - 1
            addressValue = isCommunicationModule(slot.moduleType) ? '--' : `${slot.endAddress}/${slot.iEndAddress}`;
          }
          
          worksheetData[currentRow][2 + slotIndex] = { v: addressValue, s: style };
        });
        for (let i = 2 + station.slots.length; i < maxCols; i++) {
          worksheetData[currentRow][i] = { v: '', s: noBorderStyle };
        }
        currentRow++;

        worksheetData[currentRow][0] = { v: '', s: noBorderStyle };
        const hasAdapter = station.slots.some((slot) => isCommunicationModule(slot.moduleType));
        worksheetData[currentRow][configColumns.rowLabel.index] = { v: hasAdapter ? communication.spec.row : '', s: hasAdapter ? headerStyle : noBorderStyle };
        for (let i = 2; i < maxCols; i++) {
          const slot = station.slots[i - configColumns.firstModule.index];
          const value = slot && isCommunicationModule(slot.moduleType) ? getCommunicationCellValue(slot, communication) : undefined;
          worksheetData[currentRow][i] = value !== undefined
            ? { v: value, t: typeof value === 'number' ? 'n' : 's', s: addressDataStyle }
            : { v: '', s: noBorderStyle };
        }
        currentRow++;
      });
    });

    const worksheet = XLSX.utils.aoa_to_sheet(worksheetData);

    if (!worksheet['!merges']) {
      worksheet['!merges'] = [];
    }
    titleRows.forEach(({ row, cols }) => {
      worksheet['!merges'].push({
        s: { r: row, c: 0 },
        e: { r: row + cols - 1, c: 0 },
      });
    });

    const titleRow = plcIndex > 0 ? 5 : 0;
    if (maxSlots > 0) {
      worksheet['!merges'].push({
        s: { r: titleRow, c: 1 },
        e: { r: titleRow, c: maxSlots },
      });
    }

    let mergeRow = titleRow + 1;
    filteredCabinets.forEach((cabinet: any) => {
      const cabinetMaxSlots = cabinet.stations.length > 0 ? Math.max(...cabinet.stations.map((s: any) => s.slots.length)) : 0;
      if (cabinetMaxSlots > 0) {
        worksheet['!merges'].push({
          s: { r: mergeRow, c: 1 },
          e: { r: mergeRow, c: 1 + cabinetMaxSlots },
        });
      }
      mergeRow += 1 + cabinet.stations.length * 6;
    });

    worksheet['!cols'] = [];
    for (let i = 0; i < maxCols; i++) {
      if (i === 0) {
        worksheet['!cols'].push({ wch: 25 });
      } else if (i === 1) {
        worksheet['!cols'].push({ wch: communication.spec.range ? 26 : 12.5 });
      } else {
        worksheet['!cols'].push({ wch: 15 });
      }
    }

    return {
      name: this.getName(),
      sheet: worksheet,
    };
  }

  generateForAllPLCs(configs: PLCConfig[]): { name: string; sheet: XLSX.WorkSheet } {
    configs.forEach((config) => this.validateHAInterfaceCount(config));
    const communications = configs.map(getValidatedStationCommunication);
    const labelWidth = communications.some(({ spec }) => spec.range) ? 26 : 12.5;
    const allData: { v: any; s?: any; t?: XLSX.ExcelDataType }[][] = [];
    const allMerges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];
    const allTitleRows: { row: number; cols: number }[] = [];
    let currentRow = 0;

    let maxSlots = 0;
    configs.forEach(config => {
      const filteredCabinets = config.cabinets.filter((c: any) => !c.isCPUOnly);
      const cabinetMaxSlots = filteredCabinets.length > 0
        ? Math.max(...filteredCabinets.map((c: any) => c.stations.length > 0 ? Math.max(...c.stations.map((s: any) => s.slots.length)) : 0))
        : 0;
      maxSlots = Math.max(maxSlots, cabinetMaxSlots);
    });
    const maxCols = maxSlots + 2;

    configs.forEach((config, plcIndex) => {
      const { cabinets, addressStrategy } = config;
      const isET200SPHA = config.slaveType === 'ET200SP-HA' || addressStrategy === 'et200sp-ha';
      const communication = communications[plcIndex];
      const filteredCabinets = cabinets.filter((c: any) => !c.isCPUOnly);
      let plcStationCounter = 0;

      const plcMaxSlots = filteredCabinets.length > 0
        ? Math.max(...filteredCabinets.map((c: any) => c.stations.length > 0 ? Math.max(...c.stations.map((s: any) => s.slots.length)) : 0))
        : 0;

      if (plcIndex > 0) {
        for (let i = 0; i < 5; i++) {
          allData.push(new Array(maxCols).fill(null).map(() => ({ v: '', s: {} })));
          currentRow++;
        }
      }

      const titleRowStyle = {
        fill: { fgColor: { rgb: 'FF1E4D8C' } },
        font: { bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          top: { style: 'thin', color: { rgb: 'FF000000' } },
          bottom: { style: 'thin', color: { rgb: 'FF000000' } },
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const locationStyle = {
        fill: { fgColor: { rgb: 'FFC0C0C0' } },
        font: { bold: false, color: { rgb: 'FF333333' }, sz: 11 },
        alignment: { horizontal: 'left' as const, vertical: 'center' as const },
        border: {
          top: { style: 'thin', color: { rgb: 'FF000000' } },
          bottom: { style: 'thin', color: { rgb: 'FF000000' } },
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const headerStyle = {
      fill: { fgColor: { rgb: 'FFD9E1F2' } },
      font: { bold: true, color: { rgb: 'FF000000' }, sz: 10 },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

      const slotNoDataStyle = {
        fill: { fgColor: { rgb: 'FFC0C0C0' } },
        font: { bold: false, color: { rgb: 'FF333333' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          top: { style: 'thin', color: { rgb: 'FF000000' } },
          bottom: { style: 'thin', color: { rgb: 'FF000000' } },
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const addressDataStyle = {
        fill: { fgColor: { rgb: 'FFEDF2F7' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const endAddressDataStyle = {
        fill: { fgColor: { rgb: 'FFEDF2F7' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
          bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const newPotentialGroupStartStyle = {
        fill: { fgColor: { rgb: 'FF90EE90' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const newPotentialGroupEndStyle = {
        fill: { fgColor: { rgb: 'FF90EE90' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
          bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const imModuleStyle = {
        fill: { fgColor: { rgb: 'FFD2691E' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const diModuleStyle = {
        fill: { fgColor: { rgb: 'FFFFA500' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const doModuleStyle = {
        fill: { fgColor: { rgb: 'FFADD8E6' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const aiModuleStyle = {
        fill: { fgColor: { rgb: 'FFDFD0E8' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const aoModuleStyle = {
        fill: { fgColor: { rgb: 'FF8BA88B' } },
        font: { bold: false, color: { rgb: 'FF000000' }, sz: 10 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const getModuleStyle = (moduleType: string) => {
        if (isCommunicationModule(moduleType) || moduleType.startsWith('IM-')) {
          return imModuleStyle;
        } else if (moduleType.startsWith('DI-')) {
          return diModuleStyle;
        } else if (moduleType.startsWith('DO-')) {
          return doModuleStyle;
        } else if (moduleType.startsWith('AI-')) {
          return aiModuleStyle;
        } else if (moduleType.startsWith('AO-')) {
          return aoModuleStyle;
        }
        return addressDataStyle;
      };

      const noBorderStyle = {};

      const headerRowStyle = {
        fill: { fgColor: { rgb: 'FF4A4A4A' } },
        font: { bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
        border: {
          top: { style: 'thin', color: { rgb: 'FF000000' } },
          bottom: { style: 'thin', color: { rgb: 'FF000000' } },
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const headerRowLeftStyle = {
        fill: { fgColor: { rgb: 'FF4A4A4A' } },
        font: { bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
        alignment: { horizontal: 'left' as const, vertical: 'center' as const },
        border: {
          top: { style: 'thin', color: { rgb: 'FF000000' } },
          bottom: { style: 'thin', color: { rgb: 'FF000000' } },
          left: { style: 'thin', color: { rgb: 'FF000000' } },
          right: { style: 'thin', color: { rgb: 'FF000000' } },
        },
      };

      const headerRowNoBorderStyle = {
        fill: { fgColor: { rgb: 'FF4A4A4A' } },
        font: { bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
        alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      };

      const titleRow = currentRow;
      allData[currentRow] = new Array(maxCols).fill(null).map(() => ({ v: '', s: {} }));
      allData[currentRow][0] = { v: 'NAME', s: headerRowStyle };
      allData[currentRow][1] = { v: formatConfigPlcTitle(config), s: headerRowLeftStyle };
      for (let i = 2; i <= plcMaxSlots + 1; i++) {
        allData[currentRow][i] = { v: '', s: headerRowNoBorderStyle };
      }
      for (let i = plcMaxSlots + 2; i < maxCols; i++) {
        allData[currentRow][i] = { v: '', s: noBorderStyle };
      }
      currentRow++;

      const titleRows: { row: number; cols: number }[] = [];

      filteredCabinets.forEach((cabinet: any) => {
        const startRow = currentRow;
        const stationCount = cabinet.stations.length;
        const cabinetRows = 1 + stationCount * 6;
        titleRows.push({ row: startRow - titleRow, cols: cabinetRows });
        const cabinetMaxSlots = cabinet.stations.length > 0 ? Math.max(...cabinet.stations.map((s: any) => s.slots.length)) : 0;

        allData[currentRow] = new Array(maxCols).fill(null).map(() => ({ v: '', s: {} }));
        allData[currentRow][0] = { v: cabinet.name, s: titleRowStyle };
        allData[currentRow][1] = { v: `位置：${cabinet.location}`, s: locationStyle };
        for (let i = 2; i < 2 + cabinetMaxSlots; i++) {
          allData[currentRow][i] = { v: '', s: locationStyle };
        }
        for (let i = 2 + cabinetMaxSlots; i < maxCols; i++) {
          allData[currentRow][i] = { v: '', s: noBorderStyle };
        }
        currentRow++;

        cabinet.stations.forEach((station: any) => {
          plcStationCounter++;
          allData[currentRow] = new Array(maxCols).fill(null).map(() => ({ v: '', s: {} }));
          allData[currentRow][0] = { v: '', s: noBorderStyle };
          allData[currentRow][1] = { v: `Station#${plcStationCounter}`, s: headerStyle };
          for (let i = 2; i < maxCols; i++) {
            allData[currentRow][i] = { v: '', s: noBorderStyle };
          }
          currentRow++;

          allData[currentRow] = new Array(maxCols).fill(null).map(() => ({ v: '', s: {} }));
          allData[currentRow][0] = { v: '', s: noBorderStyle };
          allData[currentRow][1] = { v: 'Slot NO.', s: headerStyle };
          station.slots.forEach((slot: any, slotIndex: number) => {
            allData[currentRow][2 + slotIndex] = { v: this.getDisplaySlotNumber(slot), s: slotNoDataStyle };
          });
          for (let i = 2 + station.slots.length; i < maxCols; i++) {
            allData[currentRow][i] = { v: '', s: noBorderStyle };
          }
          currentRow++;

          allData[currentRow] = new Array(maxCols).fill(null).map(() => ({ v: '', s: {} }));
          allData[currentRow][0] = { v: '', s: noBorderStyle };
          allData[currentRow][1] = { v: 'start address', s: headerStyle };
          station.slots.forEach((slot: any, slotIndex: number) => {
            const isNewPotentialGroup = config.plcType === 'siemens' && slot.newPotentialGroup && !isCommunicationModule(slot.moduleType);
            const style = isNewPotentialGroup ? newPotentialGroupStartStyle : addressDataStyle;
            let addressValue = config.plcType === 'ab' ? '' : (isCommunicationModule(slot.moduleType) ? '--' : slot.startAddress);
            
            if (isET200SPHA && (slot.moduleType === 'DO' || slot.moduleType === 'AO')) {
              addressValue = config.plcType === 'ab' ? '' : (isCommunicationModule(slot.moduleType) ? '--' : `${slot.startAddress}/${slot.iStartAddress}`);
            }
            
            allData[currentRow][2 + slotIndex] = { v: addressValue, s: style };
          });
          for (let i = 2 + station.slots.length; i < maxCols; i++) {
            allData[currentRow][i] = { v: '', s: noBorderStyle };
          }
          currentRow++;

          allData[currentRow] = new Array(maxCols).fill(null).map(() => ({ v: '', s: {} }));
          allData[currentRow][0] = { v: '', s: noBorderStyle };
          allData[currentRow][1] = { v: 'Module Type', s: headerStyle };
          station.slots.forEach((slot: any, slotIndex: number) => {
            const moduleType = this.getDisplayModuleType(station, slot, slotIndex);
            allData[currentRow][2 + slotIndex] = { v: moduleType, s: getModuleStyle(moduleType) };
          });
          for (let i = 2 + station.slots.length; i < maxCols; i++) {
            allData[currentRow][i] = { v: '', s: noBorderStyle };
          }
          currentRow++;

          allData[currentRow] = new Array(maxCols).fill(null).map(() => ({ v: '', s: {} }));
          allData[currentRow][0] = { v: '', s: noBorderStyle };
          allData[currentRow][1] = { v: 'end address', s: headerStyle };
          station.slots.forEach((slot: any, slotIndex: number) => {
            const isNewPotentialGroup = config.plcType === 'siemens' && slot.newPotentialGroup && !isCommunicationModule(slot.moduleType);
            const style = isNewPotentialGroup ? newPotentialGroupEndStyle : endAddressDataStyle;
            let addressValue = config.plcType === 'ab' ? '' : (isCommunicationModule(slot.moduleType) ? '--' : slot.endAddress);
            
            if (isET200SPHA && (slot.moduleType === 'DO' || slot.moduleType === 'AO')) {
              // DO地址I区结束 = Q区起始地址 + 点数 / 8 - 1
              // DO地址Q区结束 = I区起始地址 + 点数 / 8 - 1
              // AO地址I区结束 = I区起始地址（无偏移）
              // AO地址Q区结束 = Q区起始地址 + 点数 * 2 - 1
              addressValue = config.plcType === 'ab' ? '' : (isCommunicationModule(slot.moduleType) ? '--' : `${slot.endAddress}/${slot.iEndAddress}`);
            }
            
            allData[currentRow][2 + slotIndex] = { v: addressValue, s: style };
          });
          for (let i = 2 + station.slots.length; i < maxCols; i++) {
            allData[currentRow][i] = { v: '', s: noBorderStyle };
          }
          currentRow++;

          allData[currentRow] = new Array(maxCols).fill(null).map(() => ({ v: '', s: {} }));
          allData[currentRow][0] = { v: '', s: noBorderStyle };
          const hasAdapter = station.slots.some((slot) => isCommunicationModule(slot.moduleType));
          allData[currentRow][IO_WORKBOOK_TEMPLATE.configColumns.rowLabel.index] = { v: hasAdapter ? communication.spec.row : '', s: hasAdapter ? headerStyle : noBorderStyle };
          for (let i = 2; i < maxCols; i++) {
            const slot = station.slots[i - IO_WORKBOOK_TEMPLATE.configColumns.firstModule.index];
            const value = slot && isCommunicationModule(slot.moduleType) ? getCommunicationCellValue(slot, communication) : undefined;
            allData[currentRow][i] = value !== undefined
              ? { v: value, t: typeof value === 'number' ? 'n' : 's', s: addressDataStyle }
              : { v: '', s: noBorderStyle };
          }
          currentRow++;
        });
      });

      titleRows.forEach(({ row, cols }) => {
        allMerges.push({
          s: { r: titleRow + row, c: 0 },
          e: { r: titleRow + row + cols - 1, c: 0 },
        });
      });

      if (plcMaxSlots > 0) {
        allMerges.push({
          s: { r: titleRow, c: 1 },
          e: { r: titleRow, c: plcMaxSlots + 1 },
        });
      }

      let mergeRow = titleRow + 1;
      filteredCabinets.forEach((cabinet: any) => {
        const cabinetMaxSlots = cabinet.stations.length > 0 ? Math.max(...cabinet.stations.map((s: any) => s.slots.length)) : 0;
        if (cabinetMaxSlots > 0) {
          allMerges.push({
            s: { r: mergeRow, c: 1 },
            e: { r: mergeRow, c: 1 + cabinetMaxSlots },
          });
        }
        mergeRow += 1 + cabinet.stations.length * 6;
      });
    });

    const worksheet = XLSX.utils.aoa_to_sheet(allData);

    if (!worksheet['!merges']) {
      worksheet['!merges'] = [];
    }
    worksheet['!merges'].push(...allMerges);

    worksheet['!cols'] = [];
    for (let i = 0; i < maxCols; i++) {
      if (i === 0) {
        worksheet['!cols'].push({ wch: 25 });
      } else if (i === 1) {
        worksheet['!cols'].push({ wch: labelWidth });
      } else {
        worksheet['!cols'].push({ wch: 15 });
      }
    }

    return {
      name: this.getName(),
      sheet: worksheet,
    };
  }
}
