import JSZip from 'jszip';
import * as XLSX from 'xlsx-js-style';
import type { Step7CommunicationTableType, Step7CommunicationTemplates } from './Step7CommunicationTable';

export interface RawStep7Templates extends Step7CommunicationTemplates {
  rawStep7?: Uint8Array;
  rawTia1500?: Uint8Array;
}

type XmlMap = Map<string, string>;

function section(xml: string, name: string): string {
  return xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] || '';
}

function children(xml: string, parent: string, child: string): string[] {
  const body = section(xml, parent);
  const expression = new RegExp(`<${child}(?:\\s[^>]*)?/>|<${child}(?:\\s[^>]*)?>[\\s\\S]*?</${child}>`, 'g');
  return body.match(expression) || [];
}

function replaceSection(xml: string, name: string, replacement: string): string {
  return xml.replace(new RegExp(`<${name}[^>]*>[\\s\\S]*?</${name}>`), replacement);
}

function replaceCount(xml: string, name: string, count: number): string {
  return xml.replace(new RegExp(`(<${name}\\s+count=")\\d+("`), `$1${count}$2`);
}

function decodeXmlAttribute(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function attr(xml: string, name: string): string | undefined {
  const value = xml.match(new RegExp(`${name}="([^"]*)"`))?.[1];
  return value === undefined ? undefined : decodeXmlAttribute(value);
}

function replaceAttr(xml: string, name: string, value: string): string {
  const expression = new RegExp(`${name}="[^"]*"`);
  return expression.test(xml) ? xml.replace(expression, `${name}="${value}"`) : xml;
}

function normalizeXmlFragment(value: string): string {
  return value.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();
}

function styleKey(xf: string, fonts: string[], fills: string[], borders: string[]): string {
  return normalizeXmlFragment(xf
    .replace(/fontId="(\d+)"/, (_match, value) => `font=${fonts[Number(value)] || ''}`)
    .replace(/fillId="(\d+)"/, (_match, value) => `fill=${fills[Number(value)] || ''}`)
    .replace(/borderId="(\d+)"/, (_match, value) => `border=${borders[Number(value)] || ''}`));
}

function mergeStyleTables(baseXml: string, additionalXml: string): { xml: string; styleMap: number[] } {
  const baseFonts = children(baseXml, 'fonts', 'font');
  const baseFills = children(baseXml, 'fills', 'fill');
  const baseBorders = children(baseXml, 'borders', 'border');
  const additionalFonts = children(additionalXml, 'fonts', 'font');
  const additionalFills = children(additionalXml, 'fills', 'fill');
  const additionalBorders = children(additionalXml, 'borders', 'border');

  const mergeParts = (base: string[], additional: string[]) => {
    const result = [...base];
    const keys = new Map(result.map((item, index) => [normalizeXmlFragment(item), index]));
    const map = additional.map((item) => {
      const existing = keys.get(normalizeXmlFragment(item));
      if (existing >= 0) return existing;
      result.push(item);
      const index = result.length - 1;
      keys.set(normalizeXmlFragment(item), index);
      return index;
    });
    return { result, map };
  };
  const fonts = mergeParts(baseFonts, additionalFonts);
  const fills = mergeParts(baseFills, additionalFills);
  const borders = mergeParts(baseBorders, additionalBorders);

  const baseXfs = children(baseXml, 'cellXfs', 'xf');
  const additionalXfs = children(additionalXml, 'cellXfs', 'xf');
  const baseKeys = baseXfs.map((xf) => styleKey(xf, fonts.result, fills.result, borders.result));
  const styleMap = additionalXfs.map((xf) => {
    let adjusted = xf;
    const fontId = Number(attr(xf, 'fontId') || 0);
    const fillId = Number(attr(xf, 'fillId') || 0);
    const borderId = Number(attr(xf, 'borderId') || 0);
    adjusted = replaceAttr(adjusted, 'fontId', String(fonts.map[fontId] ?? fontId));
    adjusted = replaceAttr(adjusted, 'fillId', String(fills.map[fillId] ?? fillId));
    adjusted = replaceAttr(adjusted, 'borderId', String(borders.map[borderId] ?? borderId));
    const key = styleKey(adjusted, fonts.result, fills.result, borders.result);
    const existing = baseKeys.indexOf(key);
    if (existing >= 0) return existing;
    baseKeys.push(key);
    baseXfs.push(adjusted);
    return baseXfs.length - 1;
  });

  let merged = baseXml;
  merged = replaceSection(merged, 'fonts', `<fonts count="${fonts.result.length}">${fonts.result.join('')}</fonts>`);
  merged = replaceSection(merged, 'fills', `<fills count="${fills.result.length}">${fills.result.join('')}</fills>`);
  merged = replaceSection(merged, 'borders', `<borders count="${borders.result.length}">${borders.result.join('')}</borders>`);
  merged = replaceSection(merged, 'cellXfs', `<cellXfs count="${baseXfs.length}">${baseXfs.join('')}</cellXfs>`);
  return { xml: merged, styleMap };
}

function sourceCellStyles(sourceSheetXml: string): XmlMap {
  const map: XmlMap = new Map();
  const sheetData = sourceSheetXml.match(/<sheetData>[\s\S]*?<\/sheetData>/)?.[0] || '';
  // Keep self-closing cells separate from the following cell. A greedy
  // `[^>]*` consumes the slash in `/>`, causing the paired-cell branch to
  // swallow the rest of the row and lose styles such as A4.
  for (const cell of sheetData.match(/<c\b[^>]*?\/>|<c\b[^>]*>[\s\S]*?<\/c>/g) || []) {
    const reference = attr(cell, 'r');
    const style = attr(cell, 's');
    if (reference && style !== undefined) map.set(reference, style);
  }
  return map;
}

function cellMap(sheetData: string): XmlMap {
  const map: XmlMap = new Map();
  for (const cell of sheetData.match(/<c\b[^>]*?\/>|<c\b[^>]*>[\s\S]*?<\/c>/g) || []) {
    const reference = attr(cell, 'r');
    if (reference) map.set(reference, cell);
  }
  return map;
}

function rowMap(sheetData: string): XmlMap {
  const map: XmlMap = new Map();
  for (const row of sheetData.match(/<row\b[^>]*?\/>|<row\b[^>]*>[\s\S]*?<\/row>/g) || []) {
    const reference = attr(row, 'r');
    if (reference) map.set(reference, row);
  }
  return map;
}

function rowCells(rowXml: string): XmlMap {
  return cellMap(rowXml);
}

function rowOpeningTag(rowXml: string): string {
  return rowXml.match(/^<row\b[^>]*>/)?.[0] || '<row>';
}

function cellColumn(reference: string): number {
  const letters = reference.match(/^[A-Z]+/i)?.[0].toUpperCase() || '';
  let value = 0;
  for (const letter of letters) value = value * 26 + letter.charCodeAt(0) - 64;
  return value;
}

function remapWorksheetStyleAttributes(sheetXml: string, styleMap: number[]): string {
  if (!styleMap.length) return sheetXml;
  const remap = (value: string): string => String(styleMap[Number(value)] ?? 0);
  let result = sheetXml.replace(/(<col\b[^>]*\bstyle=")([0-9]+)(")/g, (_match, prefix, value, suffix) => `${prefix}${remap(value)}${suffix}`);
  result = result.replace(/(<row\b[^>]*\bs=")([0-9]+)(")/g, (_match, prefix, value, suffix) => `${prefix}${remap(value)}${suffix}`);
  return result;
}

function applyCellStyles(generatedSheetXml: string, sourceSheetXml: string, styleMap: number[] = []): string {
  const sourceStyles = sourceCellStyles(sourceSheetXml);
  const generatedData = generatedSheetXml.match(/<sheetData>[\s\S]*?<\/sheetData>/)?.[0] || '';
  const sourceData = sourceSheetXml.match(/<sheetData>[\s\S]*?<\/sheetData>/)?.[0] || '';
  const generatedRows = rowMap(generatedData);
  const sourceRows = rowMap(sourceData);

  const styleCell = (cell: string, reference: string, sourceExists: boolean): string => {
    const sourceStyle = sourceStyles.get(reference);
    let result = cell;
    if (sourceExists) result = result.replace(/\s+s="[^"]*"/g, '');
    if (sourceStyle !== undefined) {
      const style = styleMap.length ? String(styleMap[Number(sourceStyle)] ?? 0) : sourceStyle;
      result = result.replace(/^<c/, `<c s="${style}"`);
    }
    return result;
  };

  const mergedRows: string[] = [];
  for (const [rowReference, sourceRow] of sourceRows) {
    const generatedRow = generatedRows.get(rowReference);
    const sourceCellMap = rowCells(sourceRow);
    const generatedCellMap = generatedRow ? rowCells(generatedRow) : new Map<string, string>();
    const renderedCells: string[] = [];
    for (const [reference, sourceCell] of sourceCellMap) {
      const generatedCell = generatedCellMap.get(reference);
      renderedCells.push(generatedCell
        ? styleCell(generatedCell, reference, true)
        : sourceCell);
    }
    const sourceReferences = new Set(sourceCellMap.keys());
    [...generatedCellMap.entries()]
      .filter(([reference]) => !sourceReferences.has(reference))
      .sort(([left], [right]) => cellColumn(left) - cellColumn(right))
      .forEach(([reference, cell]) => renderedCells.push(styleCell(cell, reference, false)));
    mergedRows.push(`${rowOpeningTag(sourceRow)}${renderedCells.join('')}</row>`);
  }

  const sourceRowReferences = new Set(sourceRows.keys());
  for (const [reference, row] of generatedRows) {
    if (!sourceRowReferences.has(reference)) mergedRows.push(row);
  }
  const styledData = `<sheetData>${mergedRows.join('')}</sheetData>`;
  // Use the template worksheet as the XML skeleton. xlsx-js-style rewrites
  // worksheet-level metadata while serializing a workbook, which can drop
  // tab colors, sheet views, row/column formatting, merge definitions and
  // vendor extensions. Replacing only sheetData keeps every other template
  // element byte-for-byte intact.
  return remapWorksheetStyleAttributes(
    sourceSheetXml.replace(/<sheetData>[\s\S]*?<\/sheetData>/, styledData),
    styleMap,
  );
}

function sourceNameForOutput(name: string, sourceNames: Set<string>): string | undefined {
  if (sourceNames.has(name)) return name;
  const expanded = /^(EMO|UVIR|LAU)_\d+$/.exec(name);
  if (expanded) return expanded[1];
  if (name.startsWith('DET') && !name.startsWith('DET_O2_')) return 'DET10';
  if (name.startsWith('DET_O2_')) return 'DET_O2_01';
  if (name.startsWith('GC&VDB&VMB_')) return 'GC&VDB&VMB_5';
  if (name.startsWith('PT_TT')) return 'PT_TT';
  if (name.startsWith('VG')) return 'VG ';
  if (name.startsWith('风机')) return '风机';
  if (name.startsWith('门禁')) return '门禁  ';
  if (name.startsWith('广播')) return '广播';
  return undefined;
}

async function sheetXmlByName(zip: JSZip, workbookXml: string, relsXml: string): Promise<Map<string, string>> {
  const relationMap = new Map<string, string>();
  for (const relation of relsXml.match(/<Relationship[^>]+>/g) || []) {
    const id = attr(relation, 'Id');
    const target = attr(relation, 'Target');
    if (id && target) relationMap.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
  }
  const result = new Map<string, string>();
  for (const sheet of workbookXml.match(/<sheet[^>]+>/g) || []) {
    const name = attr(sheet, 'name');
    const relId = sheet.match(/r:id="([^"]+)"/)?.[1];
    const path = relId ? relationMap.get(relId) : undefined;
    if (name && path && zip.file(path)) result.set(name, await zip.file(path)!.async('string'));
  }
  return result;
}

export async function preserveStep7CommunicationFormatting(
  templates: RawStep7Templates,
  workbook: XLSX.WorkBook,
  tableType: Step7CommunicationTableType,
): Promise<Uint8Array> {
  if (!templates.rawStep7 || !templates.rawTia1500) throw new Error('通讯点表模板原始文件未加载');
  const generated = await JSZip.loadAsync(XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }));
  const step7Zip = await JSZip.loadAsync(templates.rawStep7);
  const tiaZip = await JSZip.loadAsync(templates.rawTia1500);
  const step7WorkbookXml = await step7Zip.file('xl/workbook.xml')!.async('string');
  const step7RelsXml = await step7Zip.file('xl/_rels/workbook.xml.rels')!.async('string');
  const tiaWorkbookXml = await tiaZip.file('xl/workbook.xml')!.async('string');
  const tiaRelsXml = await tiaZip.file('xl/_rels/workbook.xml.rels')!.async('string');
  const step7Sheets = await sheetXmlByName(step7Zip, step7WorkbookXml, step7RelsXml);
  const tiaSheets = await sheetXmlByName(tiaZip, tiaWorkbookXml, tiaRelsXml);
  const baseStyles = await step7Zip.file('xl/styles.xml')!.async('string');
  const tiaStyles = await tiaZip.file('xl/styles.xml')!.async('string');
  const mergedStyles = tableType === 'tia-1500h' ? mergeStyleTables(baseStyles, tiaStyles) : { xml: baseStyles, styleMap: [] };
  generated.file('xl/styles.xml', mergedStyles.xml);
  // Theme indexes are referenced by fills and fonts in styles.xml. The XLSX
  // writer emits a normalized theme, so restore the template theme alongside
  // the merged style table to keep theme-based colors identical.
  const templateTheme = await step7Zip.file('xl/theme/theme1.xml')?.async('string');
  if (templateTheme) generated.file('xl/theme/theme1.xml', templateTheme);

  const generatedWorkbookXml = await generated.file('xl/workbook.xml')!.async('string');
  const generatedRelsXml = await generated.file('xl/_rels/workbook.xml.rels')!.async('string');
  // The generated sheet XML paths are resolved again so the merged XML can be written back without relying on sheet order.
  const relationMap = new Map<string, string>();
  for (const relation of generatedRelsXml.match(/<Relationship[^>]+>/g) || []) {
    const id = attr(relation, 'Id');
    const target = attr(relation, 'Target');
    if (id && target) relationMap.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
  }
  for (const sheet of generatedWorkbookXml.match(/<sheet[^>]+>/g) || []) {
    const name = attr(sheet, 'name');
    const relId = sheet.match(/r:id="([^"]+)"/)?.[1];
    const path = relId ? relationMap.get(relId) : undefined;
    if (!name || !path) continue;
    const sourceName = tableType === 'tia-1500h' && name === 'CPU及从站'
      ? 'CPU及从站'
      : sourceNameForOutput(name, new Set(step7Sheets.keys()));
    const sourceXml = tableType === 'tia-1500h' && name === 'CPU及从站' ? tiaSheets.get('CPU及从站') : step7Sheets.get(sourceName || name);
    if (!sourceXml) continue;
    generated.file(path, applyCellStyles(await generated.file(path)!.async('string'), sourceXml, tableType === 'tia-1500h' && name === 'CPU及从站' ? mergedStyles.styleMap : []));
  }
  return generated.generateAsync({ type: 'uint8array' });
}
