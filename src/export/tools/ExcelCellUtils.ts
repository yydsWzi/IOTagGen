import type * as XLSX from 'xlsx-js-style';

/** Project-wide Excel non-empty rule, equivalent to LEN(TRIM(cell)) > 0. */
export function isExcelCellNonEmpty(cell: XLSX.CellObject | undefined): boolean {
  return !!cell && isExcelValueNonEmpty(cell.v);
}

export function isExcelValueNonEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'number' && value === 0) return false;
  return String(value).trim().length > 0;
}

export function getExcelCellString(cell: XLSX.CellObject | undefined): string {
  return isExcelCellNonEmpty(cell) ? String(cell!.v).trim() : '';
}

export function hasExcelCellStrikethrough(cell: XLSX.CellObject | undefined): boolean {
  return cell?.s?.font?.strike === true;
}

export function applyExcelCellStrikethrough(cell: XLSX.CellObject): void {
  cell.s = {
    ...(cell.s || {}),
    font: { ...(cell.s?.font || {}), strike: true },
  };
}

/** xlsx-js-style does not expose font strike from imported files; restore it from raw XML. */
export function restoreImportedStrikethrough(workbook: XLSX.WorkBook): void {
  const raw = workbook as XLSX.WorkBook & { files?: Record<string, { content?: Uint8Array }> };
  const files = raw.files;
  if (!files || typeof DOMParser === 'undefined') return;
  const decoder = new TextDecoder('utf-8');
  const stylesFile = files['xl/styles.xml'];
  if (!stylesFile?.content) return;
  const stylesDoc = new DOMParser().parseFromString(decoder.decode(stylesFile.content), 'application/xml');
  const fonts = Array.from(stylesDoc.getElementsByTagName('font')).map((font) =>
    parseFontStyle(font),
  );
  const fills = Array.from(stylesDoc.getElementsByTagName('fill')).map(parseFillStyle);
  const borders = Array.from(stylesDoc.getElementsByTagName('border')).map(parseBorderStyle);
  const xfs: Array<{ font?: Record<string, unknown>; fill?: Record<string, unknown>; border?: Record<string, unknown>; alignment?: Record<string, unknown> }> = Array.from(stylesDoc.getElementsByTagName('cellXfs')[0]?.getElementsByTagName('xf') || [])
    .map((xf) => ({
      ...(fonts[Number(xf.getAttribute('fontId') || 0)] || {}),
      fill: fills[Number(xf.getAttribute('fillId') || 0)],
      border: borders[Number(xf.getAttribute('borderId') || 0)],
      alignment: parseAlignmentStyle(xf.getElementsByTagName('alignment')[0]),
    }));
  workbook.SheetNames.forEach((sheetName, index) => {
    const ws = workbook.Sheets[sheetName];
    const file = files[`xl/worksheets/sheet${index + 1}.xml`];
    if (!ws || !file?.content) return;
    const doc = new DOMParser().parseFromString(decoder.decode(file.content), 'application/xml');
    Array.from(doc.getElementsByTagName('c')).forEach((cellNode) => {
      const style = xfs[Number(cellNode.getAttribute('s') || 0)];
      if (!style) return;
      const address = cellNode.getAttribute('r');
      if (address && ws[address]) {
        ws[address].s = {
          ...(ws[address].s || {}),
          ...style,
          font: style.font ? { ...(ws[address].s?.font || {}), ...style.font } : ws[address].s?.font,
          fill: style.fill ? { ...(ws[address].s?.fill || {}), ...style.fill } : ws[address].s?.fill,
          border: style.border ? { ...(ws[address].s?.border || {}), ...style.border } : ws[address].s?.border,
          alignment: style.alignment ? { ...(ws[address].s?.alignment || {}), ...style.alignment } : ws[address].s?.alignment,
        };
      }
    });
  });
}

function parseFontStyle(font: Element): { font: Record<string, unknown> } {
  const color = font.getElementsByTagName('color')[0];
  const fontStyle: Record<string, unknown> = {
    name: font.getElementsByTagName('name')[0]?.getAttribute('val') || undefined,
    sz: Number(font.getElementsByTagName('sz')[0]?.getAttribute('val') || 0) || undefined,
    bold: !!font.getElementsByTagName('b')[0],
    italic: !!font.getElementsByTagName('i')[0],
    strike: !!font.getElementsByTagName('strike')[0],
  };
  if (color?.getAttribute('rgb')) fontStyle.color = { rgb: color.getAttribute('rgb') };
  return { font: fontStyle };
}

function parseColor(element: Element | undefined): Record<string, unknown> | undefined {
  if (!element) return undefined;
  const rgb = element.getAttribute('rgb');
  if (rgb) return { rgb };
  const theme = element.getAttribute('theme');
  return theme ? { theme: Number(theme) } : undefined;
}

function parseFillStyle(fill: Element): Record<string, unknown> | undefined {
  const pattern = fill.getElementsByTagName('patternFill')[0];
  if (!pattern) return undefined;
  const result: Record<string, unknown> = { patternType: pattern.getAttribute('patternType') || 'none' };
  const fg = parseColor(pattern.getElementsByTagName('fgColor')[0]);
  const bg = parseColor(pattern.getElementsByTagName('bgColor')[0]);
  if (fg) result.fgColor = fg;
  if (bg) result.bgColor = bg;
  return result;
}

function parseBorderStyle(border: Element): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  ['top', 'bottom', 'left', 'right', 'diagonal'].forEach((side) => {
    const element = border.getElementsByTagName(side)[0];
    if (!element) return;
    const sideStyle: Record<string, unknown> = {};
    const style = element.getAttribute('style');
    if (style) sideStyle.style = style;
    const color = parseColor(element.getElementsByTagName('color')[0]);
    if (color) sideStyle.color = color;
    if (Object.keys(sideStyle).length > 0) result[side] = sideStyle;
  });
  return result;
}

function parseAlignmentStyle(alignment: Element | undefined): Record<string, unknown> | undefined {
  if (!alignment) return undefined;
  const result: Record<string, unknown> = {};
  const attributes: Record<string, string> = {
    horizontal: 'horizontal',
    vertical: 'vertical',
    wrapText: 'wrapText',
    textRotation: 'textRotation',
    indent: 'indent',
    readingOrder: 'readingOrder',
  };
  Object.entries(attributes).forEach(([xmlName, styleName]) => {
    const value = alignment.getAttribute(xmlName);
    if (value === null) return;
    if (['wrapText', 'shrinkToFit'].includes(xmlName)) result[styleName] = value === '1' || value === 'true';
    else if (['textRotation', 'indent', 'readingOrder'].includes(xmlName)) result[styleName] = Number(value);
    else result[styleName] = value;
  });
  return Object.keys(result).length > 0 ? result : undefined;
}
