import * as XLSX from 'xlsx-js-style';
import type { PowerPanelSheet } from '../../types/powerCable';

/**
 * 电力拉线表 - 综述 Sheet 生成器
 *
 * 格式与表格说明一致，内容为 GMS CABLE LIST 要求。
 */
export function generatePowerCableOverviewSheet(_panels: PowerPanelSheet[]): XLSX.WorkSheet {
  const overviewSheetData = [
    ['', 'GMS CABLE LIST', '', '', '', '', '', ''],
	['', '', '', '', '', '', '', ''],
    ['', '要求:', '', '', '', '', '', ''],
    ['', 1, 'FAB内 Heating Box电源线、VDB、VDP、VMB、VMP电源线采用YJVR电缆。', '', '', '', '', ''],
    ['', 2, 'FAB内VDB、VDP、VMB、VMP信号线、PLC盘柜及配电盘内信号线，采用KVVR电缆。', '', '', '', '', ''],
    ['', 3, 'FAB内侦测器电源及信号线、Heating Box信号线采用KVVRP电缆。', '', '', '', '', ''],
    ['', 4, '所有网线均采用带屏蔽型网线，采用带屏蔽的水晶头。', '', '', '', '', ''],
  ];

  const instructionsTitleStyle = {
    font: { name: '黑体', bold: true, color: { rgb: 'FF000000' }, sz: 18 },
    fill: { fgColor: { rgb: 'FFD2DAE4' } },
    alignment: { horizontal: 'center' as const, vertical: 'center' as const },
    border: {
      top: { style: 'thin', color: { rgb: 'FF000000' } },
      bottom: { style: 'thin', color: { rgb: 'FF000000' } },
      left: { style: 'thin', color: { rgb: 'FF000000' } },
      right: { style: 'thin', color: { rgb: 'FF000000' } },
    },
  };

  const introStyle = {
    font: { name: 'Calibri', bold: true, color: { rgb: 'FF000000' }, sz: 12 },
    alignment: { horizontal: 'left' as const, vertical: 'center' as const, wrapText: false },
    border: {
      top: { style: 'thin', color: { rgb: 'FF000000' } },
      bottom: { style: 'thin', color: { rgb: 'FF000000' } },
      left: { style: 'thin', color: { rgb: 'FF000000' } },
      right: { style: 'thin', color: { rgb: 'FF000000' } },
    },
  };

  const numberStyle = {
    font: { name: '宋体', bold: false, color: { rgb: 'FF000000' }, sz: 11 },
    alignment: { horizontal: 'center' as const, vertical: 'center' as const },
    border: {
      top: { style: 'thin', color: { rgb: 'FF000000' } },
      bottom: { style: 'thin', color: { rgb: 'FF000000' } },
      left: { style: 'thin', color: { rgb: 'FF000000' } },
      right: { style: 'thin', color: { rgb: 'FF000000' } },
    },
  };

  const contentNoWrapStyle = {
    font: { name: '宋体', bold: false, color: { rgb: 'FF000000' }, sz: 11 },
    alignment: { horizontal: 'left' as const, vertical: 'center' as const },
    border: {
      top: { style: 'thin', color: { rgb: 'FF000000' } },
      bottom: { style: 'thin', color: { rgb: 'FF000000' } },
      left: { style: 'thin', color: { rgb: 'FF000000' } },
      right: { style: 'thin', color: { rgb: 'FF000000' } },
    },
  };

  const borderStyle = {
    top: { style: 'thin', color: { rgb: 'FF000000' } },
    bottom: { style: 'thin', color: { rgb: 'FF000000' } },
    left: { style: 'thin', color: { rgb: 'FF000000' } },
    right: { style: 'thin', color: { rgb: 'FF000000' } },
  };

  const ws = XLSX.utils.aoa_to_sheet(overviewSheetData);
  ws['!merges'] = [
    { s: { r: 0, c: 1 }, e: { r: 0, c: 7 } },
    { s: { r: 2, c: 1 }, e: { r: 2, c: 7 } },
    { s: { r: 3, c: 2 }, e: { r: 3, c: 7 } },
    { s: { r: 4, c: 2 }, e: { r: 4, c: 7 } },
    { s: { r: 5, c: 2 }, e: { r: 5, c: 7 } },
    { s: { r: 6, c: 2 }, e: { r: 6, c: 7 } },
  ];
  ws['!cols'] = [
    { wch: 10 },
    { wch: 7 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
  ];
  ws['!rows'] = [
    { hpt: 30 },
    { hpt: 15 },
    { hpt: 25 },
    { hpt: 25 },
    { hpt: 25 },
    { hpt: 25 },
    { hpt: 25 },
  ];

  ws['B1'].s = instructionsTitleStyle;
  ws['B3'].s = introStyle;
  ws['B4'].s = numberStyle;
  ws['C4'].s = contentNoWrapStyle;
  ws['B5'].s = numberStyle;
  ws['C5'].s = contentNoWrapStyle;
  ws['B6'].s = numberStyle;
  ws['C6'].s = contentNoWrapStyle;
  ws['B7'].s = numberStyle;
  ws['C7'].s = contentNoWrapStyle;

  if (ws['!merges']) {
    ws['!merges'].forEach((merge: any) => {
      const startRow = merge.s.r;
      const endRow = merge.e.r;
      const startCol = merge.s.c;
      const endCol = merge.e.c;
      for (let row = startRow; row <= endRow; row++) {
        for (let col = startCol; col <= endCol; col++) {
          const cellAddress = XLSX.utils.encode_cell({ r: row, c: col });
          if (!ws[cellAddress]) ws[cellAddress] = { v: '' };
          if (!ws[cellAddress].s) ws[cellAddress].s = { border: { ...borderStyle } };
          else if (!ws[cellAddress].s.border) ws[cellAddress].s.border = { ...borderStyle };
        }
      }
    });
  }

  return ws;
}
