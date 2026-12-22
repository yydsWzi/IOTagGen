import * as XLSX from 'xlsx-js-style';
import { applyExcelCellStrikethrough } from './ExcelCellUtils';

// BIFF8 cell records that can hold a device name, including a formula result.
const nameCellRecords = new Set([0x00fd, 0x0204, 0x00d6, 0x0006, 0x0203, 0x027e]);

/** Restore cell font strike for Excel 97–2003 files, whose BIFF styles SheetJS omits. */
export function restoreBiff8Strikethrough(workbook: XLSX.WorkBook, buffer: ArrayBuffer): void {
  const input = new Uint8Array(buffer);
  if (input[0] !== 0xd0 || input[1] !== 0xcf || input[2] !== 0x11 || input[3] !== 0xe0) return;
  const compound = XLSX.CFB.read(input, { type: 'array' });
  const stream: ArrayLike<number> | undefined = XLSX.CFB.find(compound, '/Workbook')?.content;
  if (!stream) return;
  const bytes = stream instanceof Uint8Array ? stream : Uint8Array.from(stream);
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (offset: number) => data.getUint16(offset, true);
  if (data.byteLength < 8 || word(0) !== 0x0809 || word(4) !== 0x0600) return;

  function* records(start: number) {
    for (let pos = start; pos + 4 <= data.byteLength;) {
      const type = word(pos);
      const length = word(pos + 2);
      const body = pos + 4;
      if (type === 0x000a || body + length > data.byteLength) return;
      yield { type, length, body };
      pos = body + length;
    }
  }

  const fontStrikes: boolean[] = [];
  const xfFonts: number[] = [];
  const sheetOffsets: number[] = [];
  for (const { type, length, body } of records(0)) {
    if (type === 0x0031 && length >= 4) {
      // BIFF reserves font index 4 and omits it from the FONT record sequence.
      if (fontStrikes.length === 4) fontStrikes.push(false);
      fontStrikes.push((word(body + 2) & 0x0008) !== 0);
    } else if (type === 0x00e0 && length >= 2) {
      xfFonts.push(word(body));
    } else if (type === 0x0085 && length >= 4) {
      sheetOffsets.push(data.getUint32(body, true));
    }
  }
  const strikeStyles = new Set(xfFonts.flatMap((font, xf) => fontStrikes[font] ? [xf] : []));
  if (!strikeStyles.size || sheetOffsets.length !== workbook.SheetNames.length) return;

  sheetOffsets.forEach((offset, index) => {
    const sheet = workbook.Sheets[workbook.SheetNames[index]];
    if (!sheet) return;
    for (const { type, length, body } of records(offset)) {
      if (!nameCellRecords.has(type) || length < 6 || !strikeStyles.has(word(body + 4))) continue;
      const cell = sheet[XLSX.utils.encode_cell({ r: word(body), c: word(body + 2) })];
      if (cell) applyExcelCellStrikethrough(cell);
    }
  });
}
