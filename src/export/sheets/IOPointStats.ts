import * as XLSX from 'xlsx-js-style';
import { BaseSheetGenerator } from '../base/SheetGenerator';
import type { SheetConfig, GeneratedSheet } from '../interfaces';
import { IO_WORKBOOK_TEMPLATE } from '../template/WorkbookTemplateContract';

export class IOPointStats extends BaseSheetGenerator {
  constructor() {
    super(IO_WORKBOOK_TEMPLATE.fixedSheets[2]);
  }

  generate(config: SheetConfig): GeneratedSheet {
    const { appConfig } = config;
    const { cabinets } = appConfig;

    const statsSheetData: ({ v: string | number; f?: string } | string | number)[][] = [];
    for (let i = 0; i < 9 + cabinets.length; i++) {
      statsSheetData.push(new Array(21).fill(''));
    }

    // 模块点数：DI在标题同行（S列），DO/AI/AO依次行+1
    statsSheetData[2][18] = 'DI模块点数';
    statsSheetData[2][19] = appConfig.diModuleSize;
    statsSheetData[3][18] = 'DO模块点数';
    statsSheetData[3][19] = appConfig.doModuleSize;
    statsSheetData[4][18] = 'AI模块点数';
    statsSheetData[4][19] = appConfig.aiModuleSize;
    statsSheetData[5][18] = 'AO模块点数';
    statsSheetData[5][19] = appConfig.aoModuleSize;

    statsSheetData[2][1] = '序号\nNO.';
    statsSheetData[2][2] = 'I/O盘';
    statsSheetData[2][3] = '远程I/O站数量';
    statsSheetData[2][4] = 'DI';
    statsSheetData[2][7] = 'DO';
    statsSheetData[2][10] = 'AI';
    statsSheetData[2][13] = 'AO';
    statsSheetData[2][16] = '备注\nRemark';

    statsSheetData[3][4] = '模块数量';
    statsSheetData[3][5] = '使用点数';
    statsSheetData[3][6] = '余量点数';
    statsSheetData[3][7] = '模块数量';
    statsSheetData[3][8] = '使用点数';
    statsSheetData[3][9] = '余量点数';
    statsSheetData[3][10] = '模块数量';
    statsSheetData[3][11] = '使用点数';
    statsSheetData[3][12] = '余量点数';
    statsSheetData[3][13] = '模块数量';
    statsSheetData[3][14] = '使用点数';
    statsSheetData[3][15] = '余量点数';

    statsSheetData[4][1] = '0';
    statsSheetData[4][2] = '/';
    statsSheetData[4][3] = '/';
    statsSheetData[4][4] = '/';
    statsSheetData[4][5] = '/';
    statsSheetData[4][6] = '/';
    statsSheetData[4][7] = '/';
    statsSheetData[4][8] = '/';
    statsSheetData[4][9] = '/';
    statsSheetData[4][10] = '/';
    statsSheetData[4][11] = '/';
    statsSheetData[4][12] = '/';
    statsSheetData[4][13] = '/';
    statsSheetData[4][14] = '/';
    statsSheetData[4][15] = '/';

    let rowIndex = 5;
    cabinets.forEach((cabinet: any, index: number) => {
      const sheetName = cabinet.name || `盘柜${index + 1}`;
      statsSheetData[rowIndex][1] = index;
      statsSheetData[rowIndex][2] = sheetName;
      statsSheetData[rowIndex][3] = cabinet.stations ? cabinet.stations.length : 1;
      // DI公式引用$T$3（Excel行号=3），DO引用$T$4，AI引用$T$5，AO引用$T$6
      statsSheetData[rowIndex][4] = { v: '', f: `COUNTIF(INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L"),"DI")/$T$3` };
      statsSheetData[rowIndex][5] = { v: '', f: `SUMPRODUCT((INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L")="DI")*(LEN(TRIM(INDIRECT("\'"&C${rowIndex + 1}&"\'!$O:$O")))>0))` };
      statsSheetData[rowIndex][6] = { v: '', f: `E${rowIndex + 1}*$T$3-F${rowIndex + 1}` };
      statsSheetData[rowIndex][7] = { v: '', f: `COUNTIF(INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L"),"DO")/$T$4` };
      statsSheetData[rowIndex][8] = { v: '', f: `SUMPRODUCT((INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L")="DO")*(LEN(TRIM(INDIRECT("\'"&C${rowIndex + 1}&"\'!$O:$O")))>0))` };
      statsSheetData[rowIndex][9] = { v: '', f: `H${rowIndex + 1}*$T$4-I${rowIndex + 1}` };
      statsSheetData[rowIndex][10] = { v: '', f: `COUNTIF(INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L"),"AI")/$T$5` };
      statsSheetData[rowIndex][11] = { v: '', f: `SUMPRODUCT((INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L")="AI")*(LEN(TRIM(INDIRECT("\'"&C${rowIndex + 1}&"\'!$O:$O")))>0))` };
      statsSheetData[rowIndex][12] = { v: '', f: `K${rowIndex + 1}*$T$5-L${rowIndex + 1}` };
      statsSheetData[rowIndex][13] = { v: '', f: `COUNTIF(INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L"),"AO")/$T$6` };
      statsSheetData[rowIndex][14] = { v: '', f: `SUMPRODUCT((INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L")="AO")*(LEN(TRIM(INDIRECT("\'"&C${rowIndex + 1}&"\'!$O:$O")))>0))` };
      statsSheetData[rowIndex][15] = { v: '', f: `N${rowIndex + 1}*$T$6-O${rowIndex + 1}` };
      statsSheetData[rowIndex][16] = '以现场IO盘空间规划增加模块为准';
      rowIndex++;
    });

    const subtotalArrayIndex = rowIndex;
    statsSheetData[subtotalArrayIndex][2] = '小计';
    const dataStartExcelRow = 5;
    const dataEndExcelRow = subtotalArrayIndex - 1;
    statsSheetData[subtotalArrayIndex][3] = { v: '', f: `SUM(D${dataStartExcelRow}:D${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][4] = { v: '', f: `SUM(E${dataStartExcelRow}:E${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][5] = { v: '', f: `SUM(F${dataStartExcelRow}:F${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][6] = { v: '', f: `SUM(G${dataStartExcelRow}:G${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][7] = { v: '', f: `SUM(H${dataStartExcelRow}:H${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][8] = { v: '', f: `SUM(I${dataStartExcelRow}:I${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][9] = { v: '', f: `SUM(J${dataStartExcelRow}:J${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][10] = { v: '', f: `SUM(K${dataStartExcelRow}:K${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][11] = { v: '', f: `SUM(L${dataStartExcelRow}:L${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][12] = { v: '', f: `SUM(M${dataStartExcelRow}:M${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][13] = { v: '', f: `SUM(N${dataStartExcelRow}:N${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][14] = { v: '', f: `SUM(O${dataStartExcelRow}:O${dataEndExcelRow})` };
    statsSheetData[subtotalArrayIndex][15] = { v: '', f: `SUM(P${dataStartExcelRow}:P${dataEndExcelRow})` };

    const statsSheet = XLSX.utils.aoa_to_sheet(statsSheetData);

    statsSheet['!cols'] = [
      { wch: 4 },
      { wch: 4 },
      { wch: 26 },
      { wch: 14 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 34 },
      { wch: 4 },
      { wch: 12 },
      { wch: 4 },
      { wch: 13 },
    ];

    statsSheet['!merges'] = [];

    const statsHeaderStyle = {
      font: { name: 'SimSun', sz: 10, bold: true, color: { rgb: 'FFFFFFFF' } },
      fill: { fgColor: { rgb: 'FF000000' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FFFFFFFF' } },
        bottom: { style: 'thin', color: { rgb: 'FFFFFFFF' } },
        left: { style: 'thin', color: { rgb: 'FFFFFFFF' } },
        right: { style: 'thin', color: { rgb: 'FFFFFFFF' } },
      },
    };

    const statsDataStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFFFFFF' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsDIStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFDE9D9' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsDORemainingStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFE26B0A' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsDOStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFDAEEF3' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsAIStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFE4DFEC' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsAIRemainingStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFB1A0C7' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsAOStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFD4E8D4' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsAORemainingStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FF90EE90' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsRemarkStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFFFFFF' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsSubtotalStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFF2DCDB' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsInfoStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsInfoValueStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    for (let row = 3; row <= 4; row++) {
      for (let col = 2; col <= 17; col++) {
        const cellAddr = XLSX.utils.encode_cell({ r: row - 1, c: col - 1 });
        if (statsSheet[cellAddr]) {
          statsSheet[cellAddr].s = statsHeaderStyle;
        }
      }
    }

    for (let excelRow = dataStartExcelRow; excelRow < dataEndExcelRow; excelRow++) {
      const arrayRow = excelRow - 1;
      const cell1 = XLSX.utils.encode_cell({ r: arrayRow, c: 1 });
      if (statsSheet[cell1]) {
        statsSheet[cell1].s = {
          ...statsDataStyle,
          font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
        };
      }

      const cell2 = XLSX.utils.encode_cell({ r: arrayRow, c: 2 });
      if (statsSheet[cell2]) statsSheet[cell2].s = statsDataStyle;

      const cell3 = XLSX.utils.encode_cell({ r: arrayRow, c: 3 });
      if (statsSheet[cell3]) statsSheet[cell3].s = statsDataStyle;

      const cell4 = XLSX.utils.encode_cell({ r: arrayRow, c: 4 });
      if (statsSheet[cell4]) statsSheet[cell4].s = statsDIStyle;

      const cell5 = XLSX.utils.encode_cell({ r: arrayRow, c: 5 });
      if (statsSheet[cell5]) statsSheet[cell5].s = statsDIStyle;

      const cell6 = XLSX.utils.encode_cell({ r: arrayRow, c: 6 });
      if (statsSheet[cell6]) statsSheet[cell6].s = statsDORemainingStyle;

      const cell7 = XLSX.utils.encode_cell({ r: arrayRow, c: 7 });
      if (statsSheet[cell7]) statsSheet[cell7].s = statsDOStyle;

      const cell8 = XLSX.utils.encode_cell({ r: arrayRow, c: 8 });
      if (statsSheet[cell8]) statsSheet[cell8].s = statsDOStyle;

      const cell9 = XLSX.utils.encode_cell({ r: arrayRow, c: 9 });
      if (statsSheet[cell9]) {
        statsSheet[cell9].s = {
          ...statsDOStyle,
          fill: { fgColor: { rgb: 'FF538DD5' } },
        };
      }

      const cell10 = XLSX.utils.encode_cell({ r: arrayRow, c: 10 });
      if (statsSheet[cell10]) statsSheet[cell10].s = statsAIStyle;

      const cell11 = XLSX.utils.encode_cell({ r: arrayRow, c: 11 });
      if (statsSheet[cell11]) statsSheet[cell11].s = statsAIStyle;

      const cell12 = XLSX.utils.encode_cell({ r: arrayRow, c: 12 });
      if (statsSheet[cell12]) statsSheet[cell12].s = statsAIRemainingStyle;

      const cell13 = XLSX.utils.encode_cell({ r: arrayRow, c: 13 });
      if (statsSheet[cell13]) statsSheet[cell13].s = statsAOStyle;

      const cell14 = XLSX.utils.encode_cell({ r: arrayRow, c: 14 });
      if (statsSheet[cell14]) statsSheet[cell14].s = statsAOStyle;

      const cell15 = XLSX.utils.encode_cell({ r: arrayRow, c: 15 });
      if (statsSheet[cell15]) statsSheet[cell15].s = statsAORemainingStyle;

      const cell16 = XLSX.utils.encode_cell({ r: arrayRow, c: 16 });
      if (statsSheet[cell16]) statsSheet[cell16].s = statsRemarkStyle;
    }

    const subtotalArrayRow = subtotalArrayIndex;
    for (let col = 1; col <= 16; col++) {
      const cellAddr = XLSX.utils.encode_cell({ r: subtotalArrayRow, c: col });
      if (statsSheet[cellAddr]) {
        statsSheet[cellAddr].s = statsSubtotalStyle;
      }
    }

    const moduleInfoRowNums = [2, 3, 4, 5];
    moduleInfoRowNums.forEach(rowNum => {
      const cellS = XLSX.utils.encode_cell({ r: rowNum, c: 18 });
      const cellT = XLSX.utils.encode_cell({ r: rowNum, c: 19 });
      if (statsSheet[cellS]) statsSheet[cellS].s = statsInfoStyle;
      if (statsSheet[cellT]) statsSheet[cellT].s = statsInfoValueStyle;
    });

    return {
      name: this.getName(),
      sheet: statsSheet,
    };
  }

  generateForAllPLCs(configs: any[]): { name: string; sheet: XLSX.WorkSheet } {
    let totalRows = 5;
    configs.forEach(config => {
      totalRows += 3;
      const allCabinets = config.cabinets;
      totalRows += allCabinets.length + 1;
      if (configs.indexOf(config) < configs.length - 1) {
        totalRows += 2;
      }
    });
    totalRows += 3;

    const statsSheetData: ({ v: string | number; f?: string } | string | number)[][] = [];
    for (let i = 0; i < totalRows; i++) {
      statsSheetData.push(new Array(21).fill(''));
    }

    const firstConfig = configs[0];
    const headerMergesList: any[] = [];

    const setHeader = (rowOffset: number, config?: any) => {
      statsSheetData[rowOffset + 0][1] = '序号\nNO.';
      statsSheetData[rowOffset + 0][2] = 'I/O盘';
      statsSheetData[rowOffset + 0][3] = '远程I/O站数量';
      statsSheetData[rowOffset + 0][4] = 'DI';
      statsSheetData[rowOffset + 0][7] = 'DO';
      statsSheetData[rowOffset + 0][10] = 'AI';
      statsSheetData[rowOffset + 0][13] = 'AO';
      statsSheetData[rowOffset + 0][16] = '备注\nRemark';

      statsSheetData[rowOffset + 1][4] = '模块数量';
      statsSheetData[rowOffset + 1][5] = '使用点数';
      statsSheetData[rowOffset + 1][6] = '余量点数';
      statsSheetData[rowOffset + 1][7] = '模块数量';
      statsSheetData[rowOffset + 1][8] = '使用点数';
      statsSheetData[rowOffset + 1][9] = '余量点数';
      statsSheetData[rowOffset + 1][10] = '模块数量';
      statsSheetData[rowOffset + 1][11] = '使用点数';
      statsSheetData[rowOffset + 1][12] = '余量点数';
      statsSheetData[rowOffset + 1][13] = '模块数量';
      statsSheetData[rowOffset + 1][14] = '使用点数';
      statsSheetData[rowOffset + 1][15] = '余量点数';

      if (config) {
        // 模块点数：DI在标题同行（S列），DO/AI/AO依次行+1
        statsSheetData[rowOffset + 0][18] = 'DI模块点数';
        statsSheetData[rowOffset + 0][19] = config.diModuleSize;
        statsSheetData[rowOffset + 1][18] = 'DO模块点数';
        statsSheetData[rowOffset + 1][19] = config.doModuleSize;
        statsSheetData[rowOffset + 2][18] = 'AI模块点数';
        statsSheetData[rowOffset + 2][19] = config.aiModuleSize;
        statsSheetData[rowOffset + 3][18] = 'AO模块点数';
        statsSheetData[rowOffset + 3][19] = config.aoModuleSize;
      }

      headerMergesList.push(
        { s: { r: rowOffset, c: 1 }, e: { r: rowOffset + 1, c: 1 } },
        { s: { r: rowOffset, c: 2 }, e: { r: rowOffset + 1, c: 2 } },
        { s: { r: rowOffset, c: 3 }, e: { r: rowOffset + 1, c: 3 } },
        { s: { r: rowOffset, c: 4 }, e: { r: rowOffset, c: 6 } },
        { s: { r: rowOffset, c: 7 }, e: { r: rowOffset, c: 9 } },
        { s: { r: rowOffset, c: 10 }, e: { r: rowOffset, c: 12 } },
        { s: { r: rowOffset, c: 13 }, e: { r: rowOffset, c: 15 } },
        { s: { r: rowOffset, c: 16 }, e: { r: rowOffset + 1, c: 16 } },
      );
    };

    let rowIndex = 4;
    const plcSubtotalRows: number[] = [];
    const allDataStartRows: number[] = [];
    const allDataEndRows: number[] = [];
    const headerRows: number[] = [];
    const moduleInfoRows: number[] = [];
    // 存储每个PLC的模块点数Excel行号（用于公式动态引用）
    const plcModuleSizeRows: { di: number; do: number; ai: number; ao: number }[] = [];

    setHeader(2, firstConfig);
    moduleInfoRows.push(2, 3, 4, 5);
    // 第一个PLC的模块点数行号（Excel行号 = 数组索引 + 1）
    plcModuleSizeRows.push({ di: 3, do: 4, ai: 5, ao: 6 });

    configs.forEach((config, plcIndex) => {
      const allCabinets = config.cabinets;
      const plcModel = config.plcModel || `PLC${plcIndex + 1}`;

      if (plcIndex > 0) {
        for (let i = 0; i < 2; i++) {
          rowIndex++;
        }
        headerRows.push(rowIndex);
        setHeader(rowIndex, config);
        moduleInfoRows.push(rowIndex, rowIndex + 1, rowIndex + 2, rowIndex + 3);
        // 记录后续PLC的模块点数行号（Excel行号 = rowIndex + 1, rowIndex + 2, rowIndex + 3, rowIndex + 4）
        plcModuleSizeRows.push({
          di: rowIndex + 1,
          do: rowIndex + 2,
          ai: rowIndex + 3,
          ao: rowIndex + 4
        });
        rowIndex += 2;
      }

      // 获取当前PLC的模块点数行号（T列）
      const moduleSizeRows = plcModuleSizeRows[plcIndex];
      const diModuleCell = `$T$${moduleSizeRows.di}`;
      const doModuleCell = `$T$${moduleSizeRows.do}`;
      const aiModuleCell = `$T$${moduleSizeRows.ai}`;
      const aoModuleCell = `$T$${moduleSizeRows.ao}`;

      const dataStartRow = rowIndex;
      allDataStartRows.push(dataStartRow);

      let cabinetIndex = 0;
      allCabinets.forEach((cabinet: any) => {
        const sheetName = cabinet.name || `盘柜${cabinetIndex + 1}`;
        
        if (cabinet.isCPUOnly) {
          statsSheetData[rowIndex][1] = cabinetIndex;
          statsSheetData[rowIndex][2] = sheetName;
          for (let i = 3; i <= 15; i++) {
            statsSheetData[rowIndex][i] = '/';
          }
          statsSheetData[rowIndex][16] = 'CPU盘';
        } else {
          statsSheetData[rowIndex][1] = cabinetIndex;
          statsSheetData[rowIndex][2] = sheetName;
          statsSheetData[rowIndex][3] = cabinet.stations ? cabinet.stations.length : 1;
          // 使用当前PLC的模块点数单元格引用
          statsSheetData[rowIndex][4] = { v: '', f: `COUNTIF(INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L"),"DI")/${diModuleCell}` };
          statsSheetData[rowIndex][5] = { v: '', f: `SUMPRODUCT((INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L")="DI")*(LEN(TRIM(INDIRECT("\'"&C${rowIndex + 1}&"\'!$O:$O")))>0))` };
          statsSheetData[rowIndex][6] = { v: '', f: `E${rowIndex + 1}*${diModuleCell}-F${rowIndex + 1}` };
          statsSheetData[rowIndex][7] = { v: '', f: `COUNTIF(INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L"),"DO")/${doModuleCell}` };
          statsSheetData[rowIndex][8] = { v: '', f: `SUMPRODUCT((INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L")="DO")*(LEN(TRIM(INDIRECT("\'"&C${rowIndex + 1}&"\'!$O:$O")))>0))` };
          statsSheetData[rowIndex][9] = { v: '', f: `H${rowIndex + 1}*${doModuleCell}-I${rowIndex + 1}` };
          statsSheetData[rowIndex][10] = { v: '', f: `COUNTIF(INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L"),"AI")/${aiModuleCell}` };
          statsSheetData[rowIndex][11] = { v: '', f: `SUMPRODUCT((INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L")="AI")*(LEN(TRIM(INDIRECT("\'"&C${rowIndex + 1}&"\'!$O:$O")))>0))` };
          statsSheetData[rowIndex][12] = { v: '', f: `K${rowIndex + 1}*${aiModuleCell}-L${rowIndex + 1}` };
          statsSheetData[rowIndex][13] = { v: '', f: `COUNTIF(INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L"),"AO")/${aoModuleCell}` };
          statsSheetData[rowIndex][14] = { v: '', f: `SUMPRODUCT((INDIRECT("\'"&C${rowIndex + 1}&"\'!$L:$L")="AO")*(LEN(TRIM(INDIRECT("\'"&C${rowIndex + 1}&"\'!$O:$O")))>0))` };
          statsSheetData[rowIndex][15] = { v: '', f: `N${rowIndex + 1}*${aoModuleCell}-O${rowIndex + 1}` };
          statsSheetData[rowIndex][16] = '以现场IO盘空间规划增加模块为准';
        }
        cabinetIndex++;
        rowIndex++;
      });

      const dataEndRow = rowIndex - 1;
      allDataEndRows.push(dataEndRow);

      const subtotalRow = rowIndex;
      plcSubtotalRows.push(subtotalRow);
      statsSheetData[subtotalRow][2] = `${plcModel} 小计`;
      statsSheetData[subtotalRow][3] = { v: '', f: `SUM(D${dataStartRow + 1}:D${dataEndRow + 1})` };
      statsSheetData[subtotalRow][4] = { v: '', f: `SUM(E${dataStartRow + 1}:E${dataEndRow + 1})` };
      statsSheetData[subtotalRow][5] = { v: '', f: `SUM(F${dataStartRow + 1}:F${dataEndRow + 1})` };
      statsSheetData[subtotalRow][6] = { v: '', f: `SUM(G${dataStartRow + 1}:G${dataEndRow + 1})` };
      statsSheetData[subtotalRow][7] = { v: '', f: `SUM(H${dataStartRow + 1}:H${dataEndRow + 1})` };
      statsSheetData[subtotalRow][8] = { v: '', f: `SUM(I${dataStartRow + 1}:I${dataEndRow + 1})` };
      statsSheetData[subtotalRow][9] = { v: '', f: `SUM(J${dataStartRow + 1}:J${dataEndRow + 1})` };
      statsSheetData[subtotalRow][10] = { v: '', f: `SUM(K${dataStartRow + 1}:K${dataEndRow + 1})` };
      statsSheetData[subtotalRow][11] = { v: '', f: `SUM(L${dataStartRow + 1}:L${dataEndRow + 1})` };
      statsSheetData[subtotalRow][12] = { v: '', f: `SUM(M${dataStartRow + 1}:M${dataEndRow + 1})` };
      statsSheetData[subtotalRow][13] = { v: '', f: `SUM(N${dataStartRow + 1}:N${dataEndRow + 1})` };
      statsSheetData[subtotalRow][14] = { v: '', f: `SUM(O${dataStartRow + 1}:O${dataEndRow + 1})` };
      statsSheetData[subtotalRow][15] = { v: '', f: `SUM(P${dataStartRow + 1}:P${dataEndRow + 1})` };
      rowIndex++;
    });

    rowIndex++;

    const grandTotalRow = rowIndex;
    statsSheetData[grandTotalRow][2] = '总计';
    const subtotalCells = plcSubtotalRows.map(row => row + 1);
    statsSheetData[grandTotalRow][3] = { v: '', f: `SUM(${subtotalCells.map(row => `D${row}`).join(',')})` };
    statsSheetData[grandTotalRow][4] = { v: '', f: `SUM(${subtotalCells.map(row => `E${row}`).join(',')})` };
    statsSheetData[grandTotalRow][5] = { v: '', f: `SUM(${subtotalCells.map(row => `F${row}`).join(',')})` };
    statsSheetData[grandTotalRow][6] = { v: '', f: `SUM(${subtotalCells.map(row => `G${row}`).join(',')})` };
    statsSheetData[grandTotalRow][7] = { v: '', f: `SUM(${subtotalCells.map(row => `H${row}`).join(',')})` };
    statsSheetData[grandTotalRow][8] = { v: '', f: `SUM(${subtotalCells.map(row => `I${row}`).join(',')})` };
    statsSheetData[grandTotalRow][9] = { v: '', f: `SUM(${subtotalCells.map(row => `J${row}`).join(',')})` };
    statsSheetData[grandTotalRow][10] = { v: '', f: `SUM(${subtotalCells.map(row => `K${row}`).join(',')})` };
    statsSheetData[grandTotalRow][11] = { v: '', f: `SUM(${subtotalCells.map(row => `L${row}`).join(',')})` };
    statsSheetData[grandTotalRow][12] = { v: '', f: `SUM(${subtotalCells.map(row => `M${row}`).join(',')})` };
    statsSheetData[grandTotalRow][13] = { v: '', f: `SUM(${subtotalCells.map(row => `N${row}`).join(',')})` };
    statsSheetData[grandTotalRow][14] = { v: '', f: `SUM(${subtotalCells.map(row => `O${row}`).join(',')})` };
    statsSheetData[grandTotalRow][15] = { v: '', f: `SUM(${subtotalCells.map(row => `P${row}`).join(',')})` };

    const statsSheet = XLSX.utils.aoa_to_sheet(statsSheetData);

    statsSheet['!cols'] = [
      { wch: 4 },
      { wch: 4 },
      { wch: 26 },
      { wch: 14 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 34 },
      { wch: 4 },
      { wch: 12 },
      { wch: 4 },
      { wch: 13 },
    ];

    statsSheet['!merges'] = headerMergesList;

    const statsHeaderStyle = {
      font: { name: 'SimSun', sz: 10, bold: true, color: { rgb: 'FFFFFFFF' } },
      fill: { fgColor: { rgb: 'FF000000' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FFFFFFFF' } },
        bottom: { style: 'thin', color: { rgb: 'FFFFFFFF' } },
        left: { style: 'thin', color: { rgb: 'FFFFFFFF' } },
        right: { style: 'thin', color: { rgb: 'FFFFFFFF' } },
      },
    };

    const statsDataStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFFFFFF' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsDIStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFDE9D9' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsDORemainingStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFE26B0A' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsDOStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFDAEEF3' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsAIStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFE4DFEC' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsAIRemainingStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFB1A0C7' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsAOStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFD4E8D4' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsAORemainingStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FF90EE90' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsRemarkStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFFFFFF' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsSubtotalStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFF2DCDB' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsGrandTotalStyle = {
      font: { name: 'SimSun', sz: 10, bold: true, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFFE4B5' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: false },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsInfoStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const statsInfoValueStyle = {
      font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    const allHeaderRows = [2, ...headerRows];
    allHeaderRows.forEach(headerStartRow => {
      for (let rowOffset = 0; rowOffset <= 1; rowOffset++) {
        for (let col = 2; col <= 17; col++) {
          const cellAddr = XLSX.utils.encode_cell({ r: headerStartRow + rowOffset, c: col - 1 });
          if (statsSheet[cellAddr]) {
            statsSheet[cellAddr].s = statsHeaderStyle;
          }
        }
      }
    });

    allDataStartRows.forEach((dataStart, plcIdx) => {
      const dataEnd = allDataEndRows[plcIdx];
      for (let excelRow = dataStart; excelRow <= dataEnd; excelRow++) {
        const arrayRow = excelRow;
        const cell1 = XLSX.utils.encode_cell({ r: arrayRow, c: 1 });
        if (statsSheet[cell1]) {
          statsSheet[cell1].s = {
            ...statsDataStyle,
            font: { name: 'SimSun', sz: 10, bold: false, color: { rgb: 'FF0000FF' } },
          };
        }

        const cell2 = XLSX.utils.encode_cell({ r: arrayRow, c: 2 });
        if (statsSheet[cell2]) statsSheet[cell2].s = statsDataStyle;

        const cell3 = XLSX.utils.encode_cell({ r: arrayRow, c: 3 });
        if (statsSheet[cell3]) statsSheet[cell3].s = statsDataStyle;

        const cell4 = XLSX.utils.encode_cell({ r: arrayRow, c: 4 });
        if (statsSheet[cell4]) statsSheet[cell4].s = statsDIStyle;

        const cell5 = XLSX.utils.encode_cell({ r: arrayRow, c: 5 });
        if (statsSheet[cell5]) statsSheet[cell5].s = statsDIStyle;

        const cell6 = XLSX.utils.encode_cell({ r: arrayRow, c: 6 });
        if (statsSheet[cell6]) statsSheet[cell6].s = statsDORemainingStyle;

        const cell7 = XLSX.utils.encode_cell({ r: arrayRow, c: 7 });
        if (statsSheet[cell7]) statsSheet[cell7].s = statsDOStyle;

        const cell8 = XLSX.utils.encode_cell({ r: arrayRow, c: 8 });
        if (statsSheet[cell8]) statsSheet[cell8].s = statsDOStyle;

        const cell9 = XLSX.utils.encode_cell({ r: arrayRow, c: 9 });
        if (statsSheet[cell9]) {
          statsSheet[cell9].s = {
            ...statsDOStyle,
            fill: { fgColor: { rgb: 'FF538DD5' } },
          };
        }

        const cell10 = XLSX.utils.encode_cell({ r: arrayRow, c: 10 });
        if (statsSheet[cell10]) statsSheet[cell10].s = statsAIStyle;

        const cell11 = XLSX.utils.encode_cell({ r: arrayRow, c: 11 });
        if (statsSheet[cell11]) statsSheet[cell11].s = statsAIStyle;

        const cell12 = XLSX.utils.encode_cell({ r: arrayRow, c: 12 });
        if (statsSheet[cell12]) statsSheet[cell12].s = statsAIRemainingStyle;

        const cell13 = XLSX.utils.encode_cell({ r: arrayRow, c: 13 });
        if (statsSheet[cell13]) statsSheet[cell13].s = statsAOStyle;

        const cell14 = XLSX.utils.encode_cell({ r: arrayRow, c: 14 });
        if (statsSheet[cell14]) statsSheet[cell14].s = statsAOStyle;

        const cell15 = XLSX.utils.encode_cell({ r: arrayRow, c: 15 });
        if (statsSheet[cell15]) statsSheet[cell15].s = statsAORemainingStyle;

        const cell16 = XLSX.utils.encode_cell({ r: arrayRow, c: 16 });
        if (statsSheet[cell16]) statsSheet[cell16].s = statsRemarkStyle;
      }
    });

    plcSubtotalRows.forEach(subtotalRow => {
      for (let col = 1; col <= 16; col++) {
        const cellAddr = XLSX.utils.encode_cell({ r: subtotalRow, c: col });
        if (statsSheet[cellAddr]) {
          statsSheet[cellAddr].s = statsSubtotalStyle;
        }
      }
    });

    for (let col = 1; col <= 16; col++) {
      const cellAddr = XLSX.utils.encode_cell({ r: grandTotalRow, c: col });
      if (statsSheet[cellAddr]) {
        statsSheet[cellAddr].s = statsGrandTotalStyle;
      }
    }

    moduleInfoRows.forEach(rowNum => {
      const cellS = XLSX.utils.encode_cell({ r: rowNum, c: 18 });
      const cellT = XLSX.utils.encode_cell({ r: rowNum, c: 19 });
      if (statsSheet[cellS]) statsSheet[cellS].s = statsInfoStyle;
      if (statsSheet[cellT]) statsSheet[cellT].s = statsInfoValueStyle;
    });

    return {
      name: this.getName(),
      sheet: statsSheet,
    };
  }
}
