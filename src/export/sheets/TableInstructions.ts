import * as XLSX from 'xlsx-js-style';
import { BaseSheetGenerator } from '../base/SheetGenerator';
import type { SheetConfig, GeneratedSheet } from '../interfaces';
import { IO_WORKBOOK_TEMPLATE } from '../template/WorkbookTemplateContract';

export class TableInstructions extends BaseSheetGenerator {
  constructor() {
    super(IO_WORKBOOK_TEMPLATE.fixedSheets[0]);
  }

  generate(config: SheetConfig): GeneratedSheet {
    const instructionsSheetData = [
      ['', '云文档说明', '', '', '', '', '', ''],
      ['', '为方便项目同事查阅该表格信息及各部门同事工作间该文件最新版本的同步，故要求制表期间需按如下要求执行制表工作。', '', '', '', '', '', ''],
      ['', 1, '初版完成后便可转为在线云文档类型。\n在线文档由负责表格制作的软件工程师制作，并且只有其与软件担当具有编辑权限。\n如需他人协助制作，需做好制表工作的交接。确认协助人能完全胜任该制表工作。', '', '', '', '', ''],
      ['', 2, '软件担当及编辑工程师负责审查表格的正确性。', '', '', '', '', ''],
      ['', 3, '表格制作期间将链接公开于项目软件微信群。', '', '', '', '', ''],
      ['', 4, '表格如有改动内容需及时在线更新，确保云文档版本为最新。', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
      ['', '表格编辑注意事项', '', '', '', '', '', ''],
      ['', 1, '点的排布需按设计基础资料中IO list 结合现场设备位置图、设备清单中的分布来排布。如有疑问需及时联系设计商讨。', '', '', '', '', ''],
      ['', 2, '排点前可先将模块的布局做好，DO卡的NC,NO触点根据PLC盘体图统一修改好。', '', '', '', '', ''],
      ['', 3, '设备的点排布规则需均分排布，如LAU的排布需注意LAU的电源接线端子数量对应盘内是否满足。EMO的两个DI点分不同DI模块进行排点。', '', '', '', '', ''],
      ['', 4, '每个模块的点位排布需按顺序排布，不应跳着点位排。', '', '', '', '', ''],
      ['', 5, '同种设备的点按顺序排一起。一台设备的点尽量规划排一个模块，如VMB的STICK关断点。', '', '', '', '', ''],
      ['', 6, '注意预留点位数量，如点位不足及时与设计沟通。', '', '', '', '', ''],
      ['', 7, '与设计保持沟通，及时掌握设计变更信息，并及时更新表格。', '', '', '', '', ''],
      ['', 8, '盘体图发出来之后，软件工程师需尽早做完IOLIST的DO部分(主要正确的划分NC/NO)，然后更正盘体图里面的继电器端子的NO/NC接线，尽早发给盘厂按照正确的接法去接线或改线。', '', '', '', '', ''],
      ['', 9, '盘体图发出来之后，E-K列就可以做了，要求一周左右完成E-K列的填写。', '', '', '', '', ''],
      ['', 10, 'ET200SP HA从站组态时需按照Config表格手动设置DO及AO的I区地址。', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
      ['', 1, 'Config表格内该底色为浅色底座，带电源', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
      ['', 'IO详情表导入说明', '', '', '', '', '', ''],
      ['', 1, '设备信息导入时，盘柜名称采用标准化匹配：忽略大小写、连字符与下划线差异。', '', '', '', '', ''],
      ['', 2, '旧IO表仅通过“IO新增”功能导入；生成并检查模块配置后，按当前配置空余点位校验新增设备。', '', '', '', '', ''],
      ['', 3, '设备备注含"非IO"（不区分大小写、忽略空格）时自动跳过点位分配。', '', '', '', '', ''],
      ['', 4, '设备点位表备注支持单台预设，例如“红蜂鸣合并、带测试按钮”。生成后原备注保留在盘柜 Sheet 的 T 列，供信号拉线使用。', '', '', '', '', ''],
      ['', 5, '溢出警告弹窗中盘柜名以大写形式显示，便于现场核对。', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
      ['', '文档版本说明', '', '', '', '', '', ''],
      ['', 1, '2026/6/4 初始版本  By Dreamlu', '', '', '', '', ''],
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

    const instructionsSheet = XLSX.utils.aoa_to_sheet(instructionsSheetData);
    instructionsSheet['!merges'] = [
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
      { s: { r: 13, c: 2 }, e: { r: 13, c: 7 } },
      { s: { r: 14, c: 2 }, e: { r: 14, c: 7 } },
      { s: { r: 15, c: 2 }, e: { r: 15, c: 7 } },
      { s: { r: 16, c: 2 }, e: { r: 16, c: 7 } },
      { s: { r: 17, c: 2 }, e: { r: 17, c: 7 } },
      { s: { r: 19, c: 2 }, e: { r: 19, c: 7 } },
      { s: { r: 21, c: 1 }, e: { r: 21, c: 7 } },
      { s: { r: 22, c: 2 }, e: { r: 22, c: 7 } },
      { s: { r: 23, c: 2 }, e: { r: 23, c: 7 } },
      { s: { r: 24, c: 2 }, e: { r: 24, c: 7 } },
      { s: { r: 25, c: 2 }, e: { r: 25, c: 7 } },
      { s: { r: 26, c: 2 }, e: { r: 26, c: 7 } },
      { s: { r: 28, c: 1 }, e: { r: 28, c: 7 } },
      { s: { r: 29, c: 2 }, e: { r: 29, c: 7 } },
    ];
    instructionsSheet['!cols'] = [
      { wch: 10 },
      { wch: 7 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
    ];
    instructionsSheet['!rows'] = [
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
      { hpt: 25 },
      { hpt: 25 },
      { hpt: 40 },
      { hpt: 25 },
      { hpt: 25 },
      { hpt: 15 },
      { hpt: 20 },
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

    instructionsSheet['B1'].s = instructionsTitleStyle;
    instructionsSheet['B2'].s = introStyle;
    instructionsSheet['B3'].s = numberStyle;
    instructionsSheet['C3'].s = contentStyle;
    instructionsSheet['B4'].s = numberStyle;
    instructionsSheet['C4'].s = contentNoWrapStyle;
    instructionsSheet['B5'].s = numberStyle;
    instructionsSheet['C5'].s = contentNoWrapStyle;
    instructionsSheet['B6'].s = numberStyle;
    instructionsSheet['C6'].s = contentNoWrapStyle;
    instructionsSheet['B8'].s = instructionsTitleStyle;
    instructionsSheet['B9'].s = numberStyle;
    instructionsSheet['C9'].s = contentStyle;
    instructionsSheet['B10'].s = numberStyle;
    instructionsSheet['C10'].s = contentNoWrapStyle;
    instructionsSheet['B11'].s = numberStyle;
    instructionsSheet['C11'].s = contentStyle;
    instructionsSheet['B12'].s = numberStyle;
    instructionsSheet['C12'].s = contentNoWrapStyle;
    instructionsSheet['B13'].s = numberStyle;
    instructionsSheet['C13'].s = contentNoWrapStyle;
    instructionsSheet['B14'].s = numberStyle;
    instructionsSheet['C14'].s = contentNoWrapStyle;
    instructionsSheet['B15'].s = numberStyle;
    instructionsSheet['C15'].s = contentNoWrapStyle;
    instructionsSheet['B16'].s = numberStyle;
    instructionsSheet['C16'].s = contentStyle;
    instructionsSheet['B17'].s = numberStyle;
    instructionsSheet['C17'].s = contentStyle;
    instructionsSheet['B18'].s = numberStyle;
    instructionsSheet['C18'].s = contentNoWrapStyle;
    instructionsSheet['B20'].s = numberStyle;
    instructionsSheet['C20'].s = {
      ...contentNoWrapStyle,
      fill: { fgColor: { rgb: 'FF90EE90' } },
    };
    instructionsSheet['B22'].s = instructionsTitleStyle;
    instructionsSheet['B23'].s = numberStyle;
    instructionsSheet['C23'].s = contentStyle;
    instructionsSheet['B24'].s = numberStyle;
    instructionsSheet['C24'].s = contentStyle;
    instructionsSheet['B25'].s = numberStyle;
    instructionsSheet['C25'].s = contentStyle;
    instructionsSheet['B26'].s = numberStyle;
    instructionsSheet['C26'].s = contentStyle;
    instructionsSheet['B27'].s = numberStyle;
    instructionsSheet['C27'].s = contentStyle;
    instructionsSheet['B29'].s = instructionsTitleStyle;
    instructionsSheet['B30'].s = numberStyle;
    instructionsSheet['C30'].s = {
      font: { name: '宋体', bold: false, color: { rgb: 'FF000000' }, sz: 11 },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: {
        top: { style: 'thin', color: { rgb: 'FF000000' } },
        bottom: { style: 'thin', color: { rgb: 'FF000000' } },
        left: { style: 'thin', color: { rgb: 'FF000000' } },
        right: { style: 'thin', color: { rgb: 'FF000000' } },
      },
    };

    if (instructionsSheet['!merges']) {
      instructionsSheet['!merges'].forEach((merge: any) => {
        const startRow = merge.s.r;
        const endRow = merge.e.r;
        const startCol = merge.s.c;
        const endCol = merge.e.c;

        for (let row = startRow; row <= endRow; row++) {
          for (let col = startCol; col <= endCol; col++) {
            const cellAddress = XLSX.utils.encode_cell({ r: row, c: col });
            if (!instructionsSheet[cellAddress]) {
              instructionsSheet[cellAddress] = { v: '' };
            }
            if (!instructionsSheet[cellAddress].s) {
              instructionsSheet[cellAddress].s = { border: { ...borderStyle } };
            } else if (!instructionsSheet[cellAddress].s.border) {
              instructionsSheet[cellAddress].s.border = { ...borderStyle };
            }
          }
        }
      });
    }

    return {
      name: this.getName(),
      sheet: instructionsSheet,
    };
  }
}
