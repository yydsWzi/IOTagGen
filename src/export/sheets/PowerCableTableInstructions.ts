import * as XLSX from 'xlsx-js-style';

/**
 * 电力拉线表专用表格说明
 *
 * 内容和格式复制自 IO 表的 TableInstructions.ts，
 * 已删除"表格编辑注意事项"中第6-10条及Config说明，行号同步上调。
 */
export function generatePowerCableTableInstructionsSheet(): XLSX.WorkSheet {
  const instructionsSheetData = [
    ['', '云文档说明', '', '', '', '', '', ''],
    ['', '为方便项目同事查阅该表格信息及各部门同事工作间该文件最新版本的同步，故要求制表期间需按如下要求执行制表工作。', '', '', '', '', '', ''],
    ['', 1, '初版完成后便可转为在线云文档类型。\n在线文档由负责表格制作的软件工程师制作，并且只有其与软件担当具有编辑权限。\n如需他人协助制作，需做好制表工作的交接。确认协助人能完全胜任该制表工作。', '', '', '', '', ''],
    ['', 2, '软件担当及编辑工程师负责审查表格的正确性。', '', '', '', '', ''],
    ['', 3, '表格制作期间将链接公开于项目软件微信群。', '', '', '', '', ''],
    ['', 4, '表格如有改动内容需及时在线更新，确保云文档版本为最新。', '', '', '', '', ''],
    ['', '', '', '', '', '', '', ''],
    ['', '表格编辑注意事项', '', '', '', '', '', ''],
    ['', 1, '表中设备名称需要图纸设备名称相对应且符合项目对于设备的命名规范。', '', '', '', '', ''],
    ['', 2, '拉线编号具有唯一性，不要重复。', '', '', '', '', ''],
    ['', 3, '线缆型号的选择，需确认线缆清单配置，与电力负载表中相统一。有疑问及时与设计沟通。', '', '', '', '', ''],
    ['', 4, '制作完成仔细复核，确认设备名称、设备线型、起点接线，终点接线位置等信息是否正确。', '', '', '', '', ''],
    ['', 5, '与设计保持沟通，及时掌握设计变更信息。并及时更新表格。', '', '', '', '', ''],
    ['', '', '', '', '', '', '', ''],
    ['', '文档版本说明', '', '', '', '', '', ''],
    ['', 1, '2026/7/26 初始版本  By Dreamlu', '', '', '', '', ''],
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

  const contentStyle = {
    font: { name: '宋体', bold: false, color: { rgb: 'FF000000' }, sz: 11 },
    alignment: { horizontal: 'left' as const, vertical: 'center' as const, wrapText: true },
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

  const ws = XLSX.utils.aoa_to_sheet(instructionsSheetData);
  ws['!merges'] = [
    { s: { r: 0, c: 1 }, e: { r: 0, c: 7 } },
    { s: { r: 1, c: 1 }, e: { r: 1, c: 7 } },
    { s: { r: 2, c: 2 }, e: { r: 2, c: 7 } },
    { s: { r: 3, c: 2 }, e: { r: 3, c: 7 } },
    { s: { r: 4, c: 2 }, e: { r: 4, c: 7 } },
    { s: { r: 5, c: 2 }, e: { r: 5, c: 7 } },
    { s: { r: 7, c: 1 }, e: { r: 7, c: 7 } },
    { s: { r: 8, c: 2 }, e: { r: 8, c: 7 } },
    { s: { r: 9, c: 2 }, e: { r: 9, c: 7 } },
    { s: { r: 10, c: 2 }, e: { r: 10, c: 7 } },
    { s: { r: 11, c: 2 }, e: { r: 11, c: 7 } },
    { s: { r: 12, c: 2 }, e: { r: 12, c: 7 } },
    { s: { r: 14, c: 1 }, e: { r: 14, c: 7 } },
    { s: { r: 15, c: 2 }, e: { r: 15, c: 7 } },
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
    { hpt: 20 },
    { hpt: 50 },
    { hpt: 25 },
    { hpt: 25 },
    { hpt: 25 },
    { hpt: 15 },
    { hpt: 30 },
    { hpt: 25 },
    { hpt: 25 },
    { hpt: 30 },
    { hpt: 25 },
    { hpt: 25 },
    { hpt: 15 },
    { hpt: 30 },
    { hpt: 20 },
  ];

  ws['B1'].s = instructionsTitleStyle;
  ws['B2'].s = introStyle;
  ws['B3'].s = numberStyle;
  ws['C3'].s = contentStyle;
  ws['B4'].s = numberStyle;
  ws['C4'].s = contentNoWrapStyle;
  ws['B5'].s = numberStyle;
  ws['C5'].s = contentNoWrapStyle;
  ws['B6'].s = numberStyle;
  ws['C6'].s = contentNoWrapStyle;
  ws['B8'].s = instructionsTitleStyle;
  ws['B9'].s = numberStyle;
  ws['C9'].s = contentStyle;
  ws['B10'].s = numberStyle;
  ws['C10'].s = contentNoWrapStyle;
  ws['B11'].s = numberStyle;
  ws['C11'].s = contentStyle;
  ws['B12'].s = numberStyle;
  ws['C12'].s = contentNoWrapStyle;
  ws['B13'].s = numberStyle;
  ws['C13'].s = contentNoWrapStyle;
  ws['B15'].s = instructionsTitleStyle;
  ws['B16'].s = numberStyle;
  ws['C16'].s = {
    font: { name: '宋体', bold: false, color: { rgb: 'FF000000' }, sz: 11 },
    alignment: { horizontal: 'left' as const, vertical: 'center' as const },
    border: {
      top: { style: 'thin', color: { rgb: 'FF000000' } },
      bottom: { style: 'thin', color: { rgb: 'FF000000' } },
      left: { style: 'thin', color: { rgb: 'FF000000' } },
      right: { style: 'thin', color: { rgb: 'FF000000' } },
    },
  };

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
