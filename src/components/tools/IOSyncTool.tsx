/**
 * IO 注释同步工具
 *
 * 功能：从 IO‑List Excel 读取 DI/DO 点位描述，并自动同步到 STEP7 STL 源文件（DIDO.txt）的变量注释中。
 *
 * 处理规则：
 * - 自动跳过 QDI 结构体（DI 故障检测点，仅特殊模块才有）
 * - 动态分析每个 DI_n / DO_n 结构体的实际 BOOL 变量数量，确定模块点数
 * - 读取 IO-List 中 J 列 IO 地址与 P 列 Description，按地址匹配到源文件点位
 * - O:T 任一非空才视为已使用点位；未使用点位保留空行尾注释
 * - O:R 任一删除线视为取消点位，仅清空行尾注释；S:T 删除线不参与取消判断
 * - 地址计算以 IO-List 中同类型首个有效地址为起始，按模块顺序连续推算
 * - 若地址匹配失败，保留空注释并输出警告
 * - 仅替换行尾 // 注释，保留原始变量声明、BEGIN 初值和缩进格式
 */

import React, { useState, useRef, useCallback } from 'react';
import * as XLSX from 'xlsx-js-style';
import { Check, Copy, Download, Play, AlertCircle, FileText, FileSpreadsheet, Info, Trash2 } from 'lucide-react';
import { IO_DETAIL_COLUMNS, IO_WORKBOOK_TEMPLATE, isIODetailHeaderRow } from '../../export/template/WorkbookTemplateContract';
import { hasExcelCellStrikethrough, isExcelValueNonEmpty, restoreImportedStrikethrough } from '../../export/tools/ExcelCellUtils';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../BusyInteractionGuard';
import { Step7IOListPicker, type Step7IOListSelection, getStep7IOAllowedSheets, getStep7IOPLCOptions } from './Step7IOListContext';

// ==================== 类型定义 ====================

interface IOPoint {
  address: string;
  zone: 'I' | 'Q';
  byte: number;
  bit: number;
  description: string;
  occupied: boolean;
  cancelled: boolean;
}

interface DidoModule {
  name: string;
  moduleNumber: number;
  pointCount: number;
  diagnosticPointCount: number;
}

interface ModuleResizeTarget {
  moduleCount: number;
  pointCount: number;
}

type SyncComment =
  | { state: 'used'; description: string }
  | { state: 'unused' }
  | { state: 'missing' }
  | { state: 'cancelled' };

type ModuleDescriptions = Map<number, SyncComment[]>;

// ==================== 地址解析/格式化 ====================

/**
 * 解析西门子地址字符串，如 I0.0、Q4.7、I12
 * @returns { zone, byte, bit } 解析结果；无效地址返回 null
 */
function parseAddress(address: string): { zone: 'I' | 'Q'; byte: number; bit: number } | null {
  const cleaned = String(address ?? '').trim().toUpperCase();
  const match = cleaned.match(/^([IQ])(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const zone = match[1] as 'I' | 'Q';
  const byte = parseInt(match[2], 10);
  const bit = match[3] !== undefined ? parseInt(match[3], 10) : 0;
  if (isNaN(byte) || isNaN(bit) || bit < 0 || bit > 7) return null;
  return { zone, byte, bit };
}

function formatAddress(zone: 'I' | 'Q', byte: number, bit: number): string {
  return `${zone}${byte}.${bit}`;
}

// ==================== IO-List 解析 ====================

/**
 * 从 IO‑List Excel 工作簿中提取所有 DI/DO 点位的地址与描述
 * @param workbook - xlsx 工作簿对象
 * @returns DI/DO 点位列表及各工作表统计信息
 */
export function parseIOList(workbook: XLSX.WorkBook, allowedSheets?: Set<string>) {
  const skipSheets = new Set<string>(IO_WORKBOOK_TEMPLATE.fixedSheets);
  const diPoints: IOPoint[] = [];
  const doPoints: IOPoint[] = [];
  const sheetLogs: string[] = [];

  workbook.SheetNames.forEach((sheetName) => {
    if (skipSheets.has(sheetName)) return;
    if (allowedSheets && !allowedSheets.has(sheetName)) return;
    const ws = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    let sheetDI = 0;
    let sheetDO = 0;

    for (let r = 2; r < data.length; r++) {
      if (isIODetailHeaderRow(ws, r)) continue;
      const row = data[r];
      const typeVal = String(row[IO_DETAIL_COLUMNS.ioType.index] ?? '').trim().toUpperCase();
      const addressVal = String(row[IO_DETAIL_COLUMNS.ioAddress.index] ?? '').trim();
      const descVal = String(row[IO_DETAIL_COLUMNS.description.index] ?? '').trim().replace(/[\r\n]/g, '');
      const occupied = row
        .slice(IO_DETAIL_COLUMNS.tagName.index, IO_DETAIL_COLUMNS.remark.index + 1)
        .some(isExcelValueNonEmpty);
      const cancelled = Array.from(
        { length: IO_DETAIL_COLUMNS.equipmentId.index - IO_DETAIL_COLUMNS.tagName.index + 1 },
        (_, offset) => ws[XLSX.utils.encode_cell({
          r,
          c: IO_DETAIL_COLUMNS.tagName.index + offset,
        })],
      ).some(hasExcelCellStrikethrough);

      if (typeVal !== 'DI' && typeVal !== 'DO') continue;

      const parsedAddr = parseAddress(addressVal);
      const point: IOPoint = {
        address: parsedAddr ? formatAddress(parsedAddr.zone, parsedAddr.byte, parsedAddr.bit) : '',
        zone: parsedAddr?.zone ?? (typeVal === 'DO' ? 'Q' : 'I'),
        byte: parsedAddr?.byte ?? 0,
        bit: parsedAddr?.bit ?? 0,
        description: descVal,
        occupied,
        cancelled,
      };

      if (typeVal === 'DI') {
        diPoints.push(point);
        sheetDI++;
      } else if (typeVal === 'DO') {
        doPoints.push(point);
        sheetDO++;
      }
    }
    sheetLogs.push(`${sheetName}: DI=${sheetDI}, DO=${sheetDO}`);
  });

  return { diPoints, doPoints, sheetLogs };
}

// ==================== 源文件结构分析 ====================

/**
 * 统计一个 STRUCT 块内 BOOL 变量的数量
 * @param lines - 源文件所有行
 * @param structStartIdx - STRUCT 声明行的索引
 * @returns 该 STRUCT 内的变量数量
 */
function getStructPointCounts(lines: string[], structStartIdx: number): { pointCount: number; diagnosticPointCount: number } {
  let pointCount = 0;
  let diagnosticPointCount = 0;
  for (let i = structStartIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('END_STRUCT')) break;
    if (/^\s*(DI_\d+|DO_\d+)\s*:\s*STRUCT/.test(line)) break;
    const pointMatch = line.match(/^\s*(DI|DO)_(\d+)\s*:\s*BOOL\s*;/);
    if (pointMatch) pointCount = Math.max(pointCount, Number(pointMatch[2]));
    const diagnosticMatch = line.match(/^\s*QDI_(\d+)\s*:\s*BOOL\s*;/);
    if (diagnosticMatch) diagnosticPointCount = Math.max(diagnosticPointCount, Number(diagnosticMatch[1]));
  }
  return { pointCount, diagnosticPointCount };
}

/**
 * 分析源文件中每个 DI/DO 模块的点数（按出现顺序，跳过 QDI）
 * @param didoText - STL 源文件完整文本
 * @returns 每个模块的点数数组
 */
export function analyzeDidoStructures(didoText: string) {
  const lines = didoText.split(/\r?\n/);
  const diModules: DidoModule[] = [];
  const doModules: DidoModule[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(/^\s*(DI_\d+|DO_\d+)\s*:\s*STRUCT/);
    if (match) {
      const name = match[1];
      const moduleNumber = Number(name.slice(name.indexOf('_') + 1));
      const counts = getStructPointCounts(lines, i);
      const module = { name, moduleNumber, ...counts };
      if (name.startsWith('DI_')) diModules.push(module);
      else if (name.startsWith('DO_')) doModules.push(module);
    }
  }
  return { diModules, doModules };
}

function formatIndexedName(prefix: 'DI' | 'DO', index: number, width: number): string {
  return `${prefix}_${String(index).padStart(width, '0')}`;
}

/** Resize DI/DO declarations and their BEGIN value assignments as one atomic STL change. */
export function resizeDidoModules(
  didoText: string,
  targets: { DI: ModuleResizeTarget; DO: ModuleResizeTarget },
): string {
  const newline = didoText.includes('\r\n') ? '\r\n' : '\n';
  const lines = didoText.split(/\r?\n/);
  const beginIndex = lines.findIndex((line) => /^\s*BEGIN\s*$/.test(line));
  if (beginIndex < 0) throw new Error('STL 源码缺少 BEGIN，无法同步修改声明和值');

  type Block = { type: 'DI' | 'DO'; number: number; start: number; end: number; lines: string[] };
  const blocks: Block[] = [];
  for (let i = 0; i < beginIndex; i++) {
    const match = lines[i].match(/^\s*(DI|DO)_(\d+)\s*:\s*STRUCT\b/);
    if (!match) continue;
    let end = i + 1;
    while (end < beginIndex && !/^\s*END_STRUCT\s*;/.test(lines[end])) end++;
    if (end >= beginIndex) throw new Error(`${match[1]}_${match[2]} 声明缺少 END_STRUCT`);
    blocks.push({
      type: match[1] as 'DI' | 'DO',
      number: Number(match[2]),
      start: i,
      end,
      lines: lines.slice(i, end + 1),
    });
    i = end;
  }
  if (blocks.length === 0) throw new Error('未识别到 DI/DO STRUCT 模块声明');

  const sourceByType = {
    DI: blocks.filter((block) => block.type === 'DI').sort((a, b) => a.number - b.number),
    DO: blocks.filter((block) => block.type === 'DO').sort((a, b) => a.number - b.number),
  };
  const hasHaDiagnostics = sourceByType.DI.some((block) =>
    block.lines.some((line) => /^\s*QDI_\d+\s*:\s*BOOL\s*;/.test(line)),
  );

  const resizeBlock = (template: Block, moduleNumber: number, isNew: boolean): string[] => {
    const target = targets[template.type];
    const outerMatch = template.lines[0].match(new RegExp(`(${template.type}_)(\\d+)`));
    const width = outerMatch?.[2].length || 2;
    const header = template.lines[0].replace(
      new RegExp(`${template.type}_\\d+`),
      formatIndexedName(template.type, moduleNumber, width),
    );
    const pointRe = new RegExp(`^(\\s*)${template.type}_(\\d+)(\\s*:\\s*BOOL\\s*;)(.*)$`);
    const qdiRe = /^(\s*)QDI_(\d+)(\s*:\s*BOOL\s*;)(.*)$/;
    const pointLines = new Map<number, string>();
    const qdiLines = new Map<number, string>();
    template.lines.slice(1, -1).forEach((line) => {
      const point = line.match(pointRe);
      if (point) pointLines.set(Number(point[2]), line);
      const qdi = line.match(qdiRe);
      if (qdi) qdiLines.set(Number(qdi[2]), line);
    });
    const pointTemplate = pointLines.values().next().value as string | undefined;
    if (!pointTemplate) throw new Error(`${template.type}_${template.number} 未找到 BOOL 点位声明`);
    const qdiTemplate = qdiLines.values().next().value as string | undefined;
    const makePointLine = (pointNumber: number): string => {
      const existing = pointLines.get(pointNumber);
      if (existing && !isNew) return existing;
      return pointTemplate.replace(pointRe, (_all, indent: string, _number: string, suffix: string) =>
        `${indent}${template.type}_${pointNumber}${suffix}`,
      );
    };
    const makeQdiLine = (pointNumber: number): string => {
      const existing = qdiLines.get(pointNumber);
      if (existing && !isNew) return existing;
      const base = qdiTemplate || pointTemplate.replace(new RegExp(`${template.type}_\\d+`), 'QDI_1');
      return base.replace(qdiRe, (_all, indent: string, _number: string, suffix: string, tail: string) =>
        `${indent}QDI_${pointNumber}${suffix}${tail.replace(/DI_\d+/g, `DI_${pointNumber}`)}`,
      );
    };
    const resized = [header];
    for (let point = 1; point <= target.pointCount; point++) resized.push(makePointLine(point));
    if (template.type === 'DI' && hasHaDiagnostics) {
      for (let point = 1; point <= target.pointCount; point++) resized.push(makeQdiLine(point));
    }
    resized.push(template.lines[template.lines.length - 1]);
    return resized;
  };

  const declarationReplacement: string[] = [];
  (['DI', 'DO'] as const).forEach((type) => {
    const source = sourceByType[type];
    const target = targets[type];
    if (target.moduleCount > 0 && source.length === 0) throw new Error(`源文件没有可用于扩展的 ${type} 模块模板`);
    for (let moduleNumber = 1; moduleNumber <= target.moduleCount; moduleNumber++) {
      const existing = source.find((block) => block.number === moduleNumber);
      const template = existing || source[source.length - 1];
      declarationReplacement.push(...resizeBlock(template, moduleNumber, !existing));
    }
  });
  const firstBlock = Math.min(...blocks.map((block) => block.start));
  const lastBlock = Math.max(...blocks.map((block) => block.end));
  const declarationAdjusted = [
    ...lines.slice(0, firstBlock),
    ...declarationReplacement,
    ...lines.slice(lastBlock + 1),
  ];

  const adjustedBegin = declarationAdjusted.findIndex((line) => /^\s*BEGIN\s*$/.test(line));
  const valueRe = /^(\s*)(DI|DO)_(\d+)\.(DI|DO)_(\d+)(\s*:=.*)$/;
  const qdiValueRe = /^(\s*)DI_(\d+)\.QDI_(\d+)(\s*:=.*)$/;
  const valueLines = new Map<string, string>();
  const qdiValueLines = new Map<string, string>();
  let firstValueIndex = -1;
  let lastValueIndex = -1;
  let diValueTemplate = '';
  let doValueTemplate = '';
  let qdiValueTemplate = '';
  for (let i = adjustedBegin + 1; i < declarationAdjusted.length; i++) {
    const match = declarationAdjusted[i].match(valueRe);
    const qdiMatch = declarationAdjusted[i].match(qdiValueRe);
    if (match && match[2] === match[4]) {
      if (firstValueIndex < 0) firstValueIndex = i;
      lastValueIndex = i;
      valueLines.set(`${match[2]}:${Number(match[3])}:${Number(match[5])}`, declarationAdjusted[i]);
      if (match[2] === 'DI' && !diValueTemplate) diValueTemplate = declarationAdjusted[i];
      if (match[2] === 'DO' && !doValueTemplate) doValueTemplate = declarationAdjusted[i];
    } else if (qdiMatch) {
      if (firstValueIndex < 0) firstValueIndex = i;
      lastValueIndex = i;
      qdiValueLines.set(`DI:${Number(qdiMatch[2])}:${Number(qdiMatch[3])}`, declarationAdjusted[i]);
      if (!qdiValueTemplate) qdiValueTemplate = declarationAdjusted[i];
    }
  }
  if (firstValueIndex < 0) throw new Error('STL 源码缺少 DI/DO 初值赋值行');

  const resizedValues: string[] = [];
  (['DI', 'DO'] as const).forEach((type) => {
    const target = targets[type];
    const template = type === 'DI' ? diValueTemplate : doValueTemplate;
    if (target.moduleCount > 0 && !template) throw new Error(`源文件没有可用于扩展的 ${type} 初值模板`);
    const templateMatch = template.match(valueRe);
    const width = templateMatch?.[3].length || 2;
    for (let moduleNumber = 1; moduleNumber <= target.moduleCount; moduleNumber++) {
      for (let point = 1; point <= target.pointCount; point++) {
        const existing = valueLines.get(`${type}:${moduleNumber}:${point}`);
        if (existing) {
          resizedValues.push(existing);
        } else {
          resizedValues.push(template.replace(
            valueRe,
            (_all, indent: string, _type: string, _module: string, _inner: string, _point: string, suffix: string) =>
              `${indent}${formatIndexedName(type, moduleNumber, width)}.${type}_${point}${suffix}`,
          ));
        }
      }
      if (type === 'DI' && hasHaDiagnostics) {
        if (!qdiValueTemplate) throw new Error('HA DI 模块缺少 QDI 初值模板');
        for (let point = 1; point <= target.pointCount; point++) {
          const existing = qdiValueLines.get(`DI:${moduleNumber}:${point}`);
          if (existing) {
            resizedValues.push(existing);
          } else {
            resizedValues.push(qdiValueTemplate.replace(
              qdiValueRe,
              (_all, indent: string, _module: string, _point: string, suffix: string) =>
                `${indent}${formatIndexedName('DI', moduleNumber, width)}.QDI_${point}${suffix}`,
            ));
          }
        }
      }
    }
  });
  return [
    ...declarationAdjusted.slice(0, firstValueIndex),
    ...resizedValues,
    ...declarationAdjusted.slice(lastValueIndex + 1),
  ].join(newline);
}

// ==================== 地址匹配映射 ====================

/**
 * 推断同类型点位的起始地址
 * 优先取排序后第一个有效地址；若无有效地址则返回 byte=0, bit=0
 */
function inferBaseAddress(points: IOPoint[]): { zone: 'I' | 'Q'; byte: number; bit: number } {
  const sorted = [...points].filter((p) => p.address).sort((a, b) => {
    if (a.byte !== b.byte) return a.byte - b.byte;
    return a.bit - b.bit;
  });
  if (sorted.length === 0) return { zone: 'I', byte: 0, bit: 0 };
  return { zone: sorted[0].zone, byte: sorted[0].byte, bit: sorted[0].bit };
}

/**
 * 按模块大小和 IO-List 地址建立描述映射
 * @param moduleSizes - 源文件中各模块点数
 * @param points - IO-List 中提取的点位列表
 * @param zone - 地址区（I 对应 DI，Q 对应 DO）
 * @returns 模块描述二维数组及校验警告
 */
export function buildModuleDescriptionsByAddress(
  sourceModules: DidoModule[],
  points: IOPoint[],
  zone: 'I' | 'Q'
): { modules: ModuleDescriptions; warnings: string[]; logs: string[] } {
  const modules: ModuleDescriptions = new Map();
  const warnings: string[] = [];
  const logs: string[] = [];
  const reservedModules: string[] = [];

  // 仅使用同区且地址有效的点
  const validPoints = points.filter((p) => p.zone === zone && p.address);
  const addressMap = new Map<string, IOPoint>();
  validPoints.forEach((p) => {
    if (addressMap.has(p.address)) {
      warnings.push(`IO-List 地址重复：${p.address}，保留首次读取的描述`);
      return;
    }
    addressMap.set(p.address, p);
  });

  const base = inferBaseAddress(validPoints);
  logs.push(`地址区 ${zone} 推断起始地址: ${formatAddress(base.zone, base.byte, base.bit)}`);

  let currentByte = base.byte;
  let currentBit = base.bit;

  for (const sourceModule of sourceModules) {
    const size = sourceModule.pointCount;
    const moduleDescs: SyncComment[] = [];
    let matchedCount = 0;
    const missingAddresses: string[] = [];

    for (let j = 0; j < size; j++) {
      const offset = currentBit + j;
      const byte = currentByte + Math.floor(offset / 8);
      const bit = offset % 8;
      const addr = formatAddress(zone, byte, bit);
      const point = addressMap.get(addr);
      if (point) {
        matchedCount++;
        moduleDescs.push(point.cancelled
          ? { state: 'cancelled' }
          : point.occupied
            ? { state: 'used', description: point.description }
            : { state: 'unused' });
      } else {
        moduleDescs.push({ state: 'missing' });
        missingAddresses.push(addr);
      }
    }

    // 预留模块也必须进入映射：其声明和初值保留，但所有旧的行尾注释要清空。
    // 这些模块仍不计入有效点位数量校验，避免把预留容量误判为缺失 IO。
    modules.set(sourceModule.moduleNumber, moduleDescs);
    if (matchedCount === 0) {
      reservedModules.push(sourceModule.name);
    }

    // HA DI 的 QDI 诊断位占用地址偏移，但不参与注释同步。
    const totalBits = currentBit + size + (zone === 'I' ? sourceModule.diagnosticPointCount : 0);
    currentByte += Math.floor(totalBits / 8);
    currentBit = totalBits % 8;

    if (matchedCount > 0 && matchedCount < size) {
      warnings.push(
        `${sourceModule.name} 地址匹配不足：匹配 ${matchedCount}/${size} 点；未匹配 ${missingAddresses.join(', ')}，已保留空注释`,
      );
    }
  }

  if (reservedModules.length > 0) {
    warnings.push(`预留模块已清理声明行尾注释（保留声明和初值，不计入点位校验）：${reservedModules.join('、')}`);
  }

  const totalExpected = sourceModules
    .filter((module) => !reservedModules.includes(module.name))
    .reduce((sum, module) => sum + module.pointCount, 0);
  if (validPoints.length < totalExpected) {
    warnings.push(`IO-List ${zone} 区有效点位 (${validPoints.length}) 少于源文件总点数 (${totalExpected})`);
  } else if (validPoints.length > totalExpected) {
    warnings.push(`IO-List ${zone} 区有效点位 (${validPoints.length}) 多于源文件总点数 (${totalExpected})，多余描述忽略`);
  }

  return { modules, warnings, logs };
}

// ==================== 源文件注释替换 ====================

/**
 * 同步 DIDO.txt 中 DI/DO 变量声明行的注释
 * @param didoText - 原始文本
 * @param diModules - DI 模块描述二维数组
 * @param doModules - DO 模块描述二维数组
 * @returns 处理结果统计
 */
export function processDidoText(didoText: string, diModules: ModuleDescriptions, doModules: ModuleDescriptions) {
  const newline = didoText.includes('\r\n') ? '\r\n' : '\n';
  const lines = didoText.split(/\r?\n/);
  const newLines: string[] = [];
  let currentSection: 'DI' | 'DO' | null = null;
  let currentModuleNumber = -1;
  let currentPointIdx = 0;
  let diChanged = 0;
  let doChanged = 0;

  // 匹配 STRUCT 声明（包容缩进）
  const structRe = /^\s*(DI_\d+|DO_\d+)\s*:\s*STRUCT/;
  // 匹配变量声明行（兼容有/无缩进、有/无注释）
  const diLineRe = /^(\s*DI_\d+\s*:\s*BOOL\s*;)(.*)$/;
  const doLineRe = /^(\s*DO_\d+\s*:\s*BOOL\s*;)(.*)$/;

  const replaceComment = (match: RegExpMatchArray, description: string): string => {
    const declaration = match[1];
    const tail = match[2] || '';
    const commentIndex = tail.indexOf('//');
    const spacingSource = commentIndex >= 0 ? tail.slice(0, commentIndex) : tail;
    const spacing = spacingSource.match(/^\s*/)?.[0] || '\t';
    return `${declaration}${spacing}//${description}`;
  };

  const applySyncComment = (match: RegExpMatchArray, syncComment: SyncComment | undefined): string => {
    if (!syncComment || syncComment.state === 'missing') return replaceComment(match, '');
    if (syncComment.state === 'unused' || syncComment.state === 'cancelled') return replaceComment(match, '');
    return replaceComment(match, syncComment.description);
  };

  for (const line of lines) {
    // QDI 结构体跳过
    if (/^\s*QDI_\d+\s*:\s*STRUCT/.test(line)) {
      newLines.push(line);
      currentSection = null;
      currentModuleNumber = -1;
      continue;
    }

    const structMatch = line.match(structRe);
    if (structMatch) {
      const name = structMatch[1];
      if (name.startsWith('DI_')) {
        currentSection = 'DI';
        currentModuleNumber = parseInt(name.replace('DI_', ''), 10);
        currentPointIdx = 0;
      } else if (name.startsWith('DO_')) {
        currentSection = 'DO';
        currentModuleNumber = parseInt(name.replace('DO_', ''), 10);
        currentPointIdx = 0;
      }
      newLines.push(line);
      continue;
    }

    if (line.trim().startsWith('END_STRUCT')) {
      currentSection = null;
      currentModuleNumber = -1;
      newLines.push(line);
      continue;
    }

    // DI 区域
    if (currentSection === 'DI' && diModules.has(currentModuleNumber)) {
      const m = line.match(diLineRe);
      if (m) {
        const syncComment = diModules.get(currentModuleNumber)?.[currentPointIdx];
        newLines.push(applySyncComment(m, syncComment));
        diChanged++;
        currentPointIdx++;
        continue;
      }
    }

    // DO 区域
    if (currentSection === 'DO' && doModules.has(currentModuleNumber)) {
      const m = line.match(doLineRe);
      if (m) {
        const syncComment = doModules.get(currentModuleNumber)?.[currentPointIdx];
        newLines.push(applySyncComment(m, syncComment));
        doChanged++;
        currentPointIdx++;
        continue;
      }
    }

    newLines.push(line);
  }

  return { newText: newLines.join(newline), diChanged, doChanged };
}

// ==================== React 组件 ====================

export const IOSyncTool: React.FC = () => {
  const [logs, setLogs] = useState<string[]>([]);
  const [resultText, setResultText] = useState<string | null>(null);
  const [diChanged, setDiChanged] = useState(0);
  const [doChanged, setDoChanged] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceMode, setSourceMode] = useState<'file' | 'paste'>('file');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied'>('idle');
  const [moduleInfo, setModuleInfo] = useState<ReturnType<typeof analyzeDidoStructures> | null>(null);
  const [resizeTargets, setResizeTargets] = useState({
    DI: { moduleCount: 0, pointCount: 0 },
    DO: { moduleCount: 0, pointCount: 0 },
  });
  const [workingSource, setWorkingSource] = useState<string | null>(null);
  const [ioSelection, setIoSelection] = useState<Step7IOListSelection>({ options: [], selectedIndex: 0 });

  const excelRef = useRef<HTMLInputElement>(null);
  const didoRef = useRef<HTMLInputElement>(null);
  const pastedSourceRef = useRef<HTMLTextAreaElement>(null);

  const addLog = useCallback((msg: string) => setLogs((prev) => [...prev, msg]), []);

  const readRawSource = async (): Promise<string> => {
    if (sourceMode === 'paste') {
      const text = pastedSourceRef.current?.value ?? '';
      if (!text) throw new Error('请先粘贴 STL 源码');
      return text;
    }
    const file = didoRef.current?.files?.[0];
    if (!file) throw new Error('请先选择 STL 源码文件');
    return file.text();
  };

  const readCurrentSource = async (): Promise<string> => workingSource ?? readRawSource();

  const handleAnalyzeModules = async () => {
    setError(null);
    try {
      const source = await readRawSource();
      const info = analyzeDidoStructures(source);
      if (info.diModules.length === 0 && info.doModules.length === 0) {
        throw new Error('未识别到 DI/DO STRUCT 模块');
      }
      setModuleInfo(info);
      setResizeTargets({
        DI: {
          moduleCount: info.diModules.length,
          pointCount: Math.max(0, ...info.diModules.map((module) => module.pointCount)),
        },
        DO: {
          moduleCount: info.doModules.length,
          pointCount: Math.max(0, ...info.doModules.map((module) => module.pointCount)),
        },
      });
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleResizeModules = async () => {
    setError(null);
    try {
      if (!window.confirm('模块扩展会改写导入的 STL 源码中的 STRUCT、初值及 HA QDI 内容。请确认源文件中的模块配置和地址没有需要保留的未保存修改，是否继续？')) return;
      for (const type of ['DI', 'DO'] as const) {
        const target = resizeTargets[type];
        if (!Number.isInteger(target.moduleCount) || target.moduleCount < 0) {
          throw new Error(`${type} 目标模块数必须是非负整数`);
        }
        if (!Number.isInteger(target.pointCount) || target.pointCount < 1) {
          throw new Error(`${type} 模块点数必须是正整数`);
        }
      }
      const source = await readCurrentSource();
      const resized = resizeDidoModules(source, resizeTargets);
      setWorkingSource(resized);
      setResultText(resized);
      setDiChanged(0);
      setDoChanged(0);
      setCopyStatus('idle');
      addLog(
        `模块扩展完成：DI ${resizeTargets.DI.moduleCount}×${resizeTargets.DI.pointCount}，` +
        `DO ${resizeTargets.DO.moduleCount}×${resizeTargets.DO.pointCount}`,
      );
    } catch (e: any) {
      setError(`模块扩展失败: ${e.message}`);
    }
  };

  const handleClear = () => {
    if (isProcessing) return;
    if (didoRef.current) didoRef.current.value = '';
    if (excelRef.current) excelRef.current.value = '';
    if (pastedSourceRef.current) pastedSourceRef.current.value = '';
    setWorkingSource(null); setModuleInfo(null); setResultText(null); setLogs([]); setError(null);
    setIoSelection({ options: [], selectedIndex: 0 });
    setDiChanged(0); setDoChanged(0); setCopyStatus('idle');
  };

  const handleProcess = async () => {
    setError(null);
    setLogs([]);
    setResultText(null);
    setDiChanged(0);
    setDoChanged(0);
    setCopyStatus('idle');

    const excelFile = excelRef.current?.files?.[0];
    const didoFile = didoRef.current?.files?.[0];
    const pastedSource = pastedSourceRef.current?.value ?? '';
    if (!excelFile || (sourceMode === 'file' ? !didoFile : pastedSource.length === 0)) {
      setError(sourceMode === 'file'
        ? '请同时选择 IO‑List Excel 文件和 DIDO.txt 文件'
        : '请选择 IO‑List Excel 文件并粘贴 STL 源码');
      return;
    }

    setIsProcessing(true);
    await waitForBusyGuardPaint();
    try {
      const excelData = await excelFile.arrayBuffer();
      const workbook = XLSX.read(excelData, { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(workbook);
      const effectiveSelection = ioSelection.options.length ? ioSelection : { options: getStep7IOPLCOptions(workbook), selectedIndex: 0 };
      if (effectiveSelection.error) throw new Error(effectiveSelection.error);
      const allowedSheets = getStep7IOAllowedSheets(workbook, effectiveSelection);
      const { diPoints, doPoints, sheetLogs } = parseIOList(workbook, allowedSheets);
      sheetLogs.forEach((l) => addLog(l));
      addLog(
        `从 Excel 读取 DI: ${diPoints.length} 点（已用 ${diPoints.filter((point) => point.occupied).length}），` +
        `DO: ${doPoints.length} 点（已用 ${doPoints.filter((point) => point.occupied).length}）`,
      );

      const didoText = sourceMode === 'file' ? await didoFile!.text() : pastedSource;
      const { diModules: diStructures, doModules: doStructures } = analyzeDidoStructures(didoText);
      addLog(`源文件 DI 模块: ${diStructures.length} 个，点数: [${diStructures.map((module) => module.pointCount).join(', ')}]`);
      addLog(`源文件 DO 模块: ${doStructures.length} 个，点数: [${doStructures.map((module) => module.pointCount).join(', ')}]`);
      const diagnosticModules = diStructures.filter((module) => module.diagnosticPointCount > 0);
      if (diagnosticModules.length > 0) {
        addLog(`检测到 HA DI 诊断段: ${diagnosticModules.length} 个模块（QDI 不同步注释，仅计入地址偏移）`);
      }

      const { modules: diModules, warnings: diWarnings, logs: diLogs } = buildModuleDescriptionsByAddress(
        diStructures,
        diPoints,
        'I'
      );
      const { modules: doModules, warnings: doWarnings, logs: doLogs } = buildModuleDescriptionsByAddress(
        doStructures,
        doPoints,
        'Q'
      );

      [...diLogs, ...doLogs].forEach((l) => addLog(l));
      [...diWarnings, ...doWarnings].forEach((w) => addLog(w));

      const result = processDidoText(didoText, diModules, doModules);
      setResultText(result.newText);
      setDiChanged(result.diChanged);
      setDoChanged(result.doChanged);
      addLog(`已处理 DI 声明: ${result.diChanged} 条`);
      addLog(`已处理 DO 声明: ${result.doChanged} 条`);
      addLog('处理完成！');
    } catch (e: any) {
      setError(`处理出错: ${e.message}`);
      addLog(`错误: ${e.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultText) return;
    const blob = new Blob([resultText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'DIDO.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    if (!resultText) return;
    try {
      await navigator.clipboard.writeText(resultText);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = resultText;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    setCopyStatus('copied');
  };

  return (
    <div className="space-y-5">
      <BusyInteractionGuard active={isProcessing} />
      {/* 说明 */}
      <div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300">
          <Info size={18} className="text-orange-400 flex-shrink-0 mt-0.5" />
        <p>
          上传 IO‑List Excel 和 STEP7 STL 源文件 (DIDO.txt)。工具会分析每个模块的真实点数，读取 J 列 IO 地址和 P 列 Description，按地址匹配后完成注释替换。O:T 用于占用判断；O:R 任一删除线仅清空对应行尾注释，声明和 BEGIN 初值保持不变；S:T 删除线不参与取消判断。
        </p>
      </div>

      {/* 文件选择 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-gray-300 text-sm flex items-center gap-1.5">
            <FileText size={16} className="text-orange-400" />
            STL 源码
          </label>
          <div className="inline-flex bg-gray-800 border border-gray-600 rounded p-0.5" role="tablist">
            <button
              type="button"
              onClick={() => {
                setSourceMode('file');
                setWorkingSource(null);
              }}
              className={`px-3 py-1 text-xs rounded ${sourceMode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400 hover:text-white'}`}
            >
              文件
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('paste');
                setWorkingSource(null);
              }}
              className={`px-3 py-1 text-xs rounded ${sourceMode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400 hover:text-white'}`}
            >
              粘贴
            </button>
          </div>
          <input
            ref={didoRef}
            type="file"
            accept=".txt"
            onChange={() => {
              setWorkingSource(null);
              void handleAnalyzeModules();
            }}
            className={`${sourceMode === 'file' ? 'block' : 'hidden'} w-full text-sm text-gray-300
                file:mr-3 file:py-2 file:px-3 file:rounded file:border-0
                file:text-sm file:font-medium file:bg-orange-500 file:text-white
                hover:file:bg-orange-600 transition`}
          />
          <textarea
            ref={pastedSourceRef}
            onChange={() => {
              setWorkingSource(null);
              setModuleInfo(null);
            }}
            onBlur={() => {
              if (pastedSourceRef.current?.value.trim()) void handleAnalyzeModules();
            }}
            spellCheck={false}
            className={`${sourceMode === 'paste' ? 'block' : 'hidden'} w-full h-56 resize-y bg-gray-900 border border-gray-600 rounded p-3 text-xs text-gray-200 font-mono focus:outline-none focus:border-orange-500`}
            placeholder="粘贴 STL 源码"
          />
        </div>

        <Step7IOListPicker inputRef={excelRef} selection={ioSelection} onSelectionChange={setIoSelection} />
      </div>

      {moduleInfo && <div className="border border-gray-700 bg-gray-800/50 rounded-lg px-3 py-2 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-medium text-gray-200">STL 模块扩展</h4>
            <p className="text-xs text-gray-400 mt-1">同步调整 STRUCT 声明、HA QDI 点位和 BEGIN 初值。</p>
          </div>
          <button
            type="button"
            onClick={() => void handleAnalyzeModules()}
            className="px-3 py-1 bg-gray-700 hover:bg-gray-600 border border-gray-600 rounded text-xs text-white transition"
          >
            读取当前模块
          </button>
        </div>
        {moduleInfo && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {(['DI', 'DO'] as const).map((type) => {
              const modules = type === 'DI' ? moduleInfo.diModules : moduleInfo.doModules;
              const currentPoints = Array.from(new Set(modules.map((module) => module.pointCount))).join(' / ') || '0';
              const hasQdi = type === 'DI' && modules.some((module) => module.diagnosticPointCount > 0);
              return (
                <div key={type} className="border border-gray-700 rounded p-2 space-y-1">
                  <div className="text-xs text-gray-300">
                    当前 {type}：{modules.length} 个模块，每模块 {currentPoints} 点
                    {hasQdi ? '（含 HA QDI）' : ''}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <label className="text-xs text-gray-400">
                      目标模块数
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={resizeTargets[type].moduleCount}
                        onChange={(event) => setResizeTargets((current) => ({
                          ...current,
                          [type]: { ...current[type], moduleCount: Number(event.target.value) },
                        }))}
                        className="mt-1 w-full bg-gray-900 border border-gray-600 rounded px-2 py-1 text-sm text-white"
                      />
                    </label>
                    <label className="text-xs text-gray-400">
                      每模块点数
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={resizeTargets[type].pointCount}
                        onChange={(event) => setResizeTargets((current) => ({
                          ...current,
                          [type]: { ...current[type], pointCount: Number(event.target.value) },
                        }))}
                        className="mt-1 w-full bg-gray-900 border border-gray-600 rounded px-2 py-1 text-sm text-white"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
            <div className="md:col-span-2 flex justify-end">
              <button
                type="button"
                onClick={() => void handleResizeModules()}
                className="px-3 py-1 bg-orange-500 hover:bg-orange-600 rounded text-xs text-white transition"
              >
                应用模块扩展
              </button>
            </div>
          </div>
        )}
      </div>}

      {/* 操作按钮 */}
      <div className="flex gap-3">
        <button type="button" onClick={handleClear} disabled={isProcessing} title="清除已导入的源码、表格和结果" className="flex items-center gap-2 px-3 py-2 bg-gray-700 hover:bg-gray-600 disabled:opacity-50 border border-gray-600 rounded text-sm text-white transition"><Trash2 size={16} />清除</button>
        <button
          onClick={handleProcess}
          disabled={isProcessing}
          className="flex items-center gap-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed rounded text-sm font-medium text-white transition"
        >
          <Play size={16} />
          {isProcessing ? '处理中...' : '开始同步'}
        </button>
        {resultText && (
          <>
            <button
              onClick={handleCopy}
              className="flex items-center gap-2 px-4 py-2 bg-gray-700 hover:bg-gray-600 border border-gray-600 rounded text-sm font-medium text-white transition"
            >
              {copyStatus === 'copied' ? <Check size={16} /> : <Copy size={16} />}
              {copyStatus === 'copied' ? '已复制' : '复制'}
            </button>
            <button
              onClick={handleDownload}
              className="flex items-center gap-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 rounded text-sm font-medium text-white transition"
            >
              <Download size={16} /> 下载 TXT
            </button>
          </>
        )}
      </div>

      {/* 错误提示 */}
      {error && (
        <div className="flex items-center gap-2 p-3 bg-red-900/30 border border-red-500/40 rounded-lg text-red-300 text-sm">
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      {/* 处理日志 */}
      {logs.length > 0 && (
        <div className="bg-gray-800 rounded-lg border border-gray-700 p-3 space-y-1 max-h-60 overflow-auto">
          <h4 className="text-xs font-semibold text-gray-400 mb-2">处理日志</h4>
          {logs.map((l, i) => (
            <div key={i} className="text-xs text-gray-300 font-mono">
              {l}
            </div>
          ))}
        </div>
      )}

      {/* 结果预览 */}
      {resultText && (
        <div className="bg-gray-800 rounded-lg border border-gray-700 p-3">
          <h4 className="text-xs font-semibold text-gray-400 mb-2">
            预览（DI: {diChanged} 条，DO: {doChanged} 条）
          </h4>
          <pre className="text-xs text-gray-300 font-mono max-h-96 overflow-auto whitespace-pre-wrap">
            {resultText.slice(0, 2000)}
            {resultText.length > 2000 && '\n...（仅显示前 2000 字符）'}
          </pre>
        </div>
      )}
    </div>
  );
};
