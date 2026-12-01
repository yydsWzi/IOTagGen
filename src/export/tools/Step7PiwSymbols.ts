import * as iconv from 'iconv-lite';
import * as XLSX from 'xlsx-js-style';
import { IO_DETAIL_COLUMNS } from '../template/WorkbookTemplateContract';
import { getExcelCellString, hasExcelCellStrikethrough } from './ExcelCellUtils';
import { decodeStep7Cfg } from './Step7CfgGenerator';
import { MAX_ADDRESS } from './AddressConflictChecker';

const SYMBOL_LENGTH = 24;
const COMMENT_LENGTH = 80;
const OUTPUT_ENCODING = 'gbk';
const RESERVED = new Set(('PI PIW PEB PEW PED PIB PID PQ PQB PQW PQD PA PAB PAW PAD I IB IW ID E EB EW ED Q QB QW QD A AB AW AD M MB MW MD DB DBB DBW DBD DBX DI DIB DIW DID DIX L LB LW LD T C Z OB FC FB SFC SFB UDT VAT TEMP STATIC STAT IN OUT IN_OUT VAR VAR_INPUT VAR_OUTPUT VAR_IN_OUT VAR_TEMP VAR_STAT VAR_GLOBAL VAR_CONSTANT END_VAR BEGIN END BLOCK FUNCTION END_FUNCTION FUNCTION_BLOCK END_FUNCTION_BLOCK DATA_BLOCK END_DATA_BLOCK ORGANIZATION_BLOCK END_ORGANIZATION_BLOCK STRUCT END_STRUCT ARRAY OF AT TYPE END_TYPE TITLE VERSION NETWORK TRUE FALSE BOOL BYTE WORD DWORD INT DINT REAL TIME S5TIME DATE TIME_OF_DAY DATE_AND_TIME CHAR STRING POINTER ANY TIMER COUNTER VOID NIL RETURN IF THEN ELSE ELSIF END_IF CASE END_CASE FOR TO BY DO END_FOR WHILE END_WHILE REPEAT UNTIL END_REPEAT EXIT CONTINUE AND OR XOR NOT MOD DIV').split(' '));

interface AscRecord {
  readonly raw: string;
  readonly line: number;
  readonly format: 'fixed' | 'columns';
  readonly name: string;
  readonly address?: number;
  readonly piw?: number;
  readonly commentStart: number;
}

export interface PiwAscSource {
  readonly records: readonly (AscRecord | string)[];
  readonly format: AscRecord['format'];
  readonly nameMap: ReadonlyMap<string, readonly AscRecord[]>;
  readonly addressMap: ReadonlyMap<number, readonly AscRecord[]>;
  readonly trailingNewline: boolean;
}

function getPiwAddress(value: string): number | undefined {
  const match = value.trim().match(/^PIW\s*(\d+)$/i);
  if (!match) return undefined;
  const address = Number(match[1]);
  return Number.isSafeInteger(address) ? address : undefined;
}

function parseAbsoluteAddress(value: string): number | undefined {
  if (!/^\d+$/.test(value)) return undefined;
  const address = Number(value);
  return Number.isSafeInteger(address) ? address : undefined;
}

export function parsePiwAsc(source: Uint8Array): PiwAscSource {
  const { text, encoding } = decodeStep7Cfg(source);
  if (encoding !== 'utf-8' && encoding !== 'gb18030') throw new Error('请使用 GBK 或 UTF-8 编码的 STEP7 ASC。');
  const lines = text.split(/\r\n|\r|\n/);
  const trailingNewline = lines.at(-1) === '';
  if (trailingNewline) lines.pop();
  const nameMap = new Map<string, AscRecord[]>();
  const addressMap = new Map<number, AscRecord[]>();
  const records = lines.map((raw, index): AscRecord | string => {
    if (!raw.trim()) return raw;
    const prefix = raw.indexOf(',');
    if (prefix < 0 || !/^\d+$/.test(raw.slice(0, prefix))) throw new Error('ASC 第 ' + (index + 1) + ' 行缺少数字前缀。');
    const body = raw.slice(prefix + 1);
    const fields = body.split(',');
    const bytes = iconv.encode(body, encoding);
    const operand = bytes.length === 126 ? iconv.decode(bytes.subarray(24, 36), encoding).trim() : '';
    let record: AscRecord;
    if (/^[A-Z]+\s+\d/i.test(operand)) {
      const piw = getPiwAddress(operand);
      const address = parseAbsoluteAddress(operand.match(/^[A-Z]+\s+(\d+)$/i)?.[1] ?? '');
      const name = iconv.decode(bytes.subarray(0, SYMBOL_LENGTH), encoding).trim();
      const commentStart = prefix + 1 + iconv.decode(bytes.subarray(0, 46), encoding).length;
      record = { raw, line: index + 1, format: 'fixed', name, address, piw, commentStart };
    } else if (fields.length === 5 || fields.length === 6) {
      const name = fields[0].trim();
      const address = parseAbsoluteAddress(fields[2].trim());
      const piw = fields.length === 5 && fields[1].trim().toUpperCase() === 'PIW' ? address : undefined;
      record = { raw, line: index + 1, format: 'columns', name, address, piw, commentStart: raw.lastIndexOf(',') + 1 };
    } else {
      throw new Error('ASC 第 ' + (index + 1) + ' 行格式无效。变量行应为 6 列，块行应为 7 列，也可使用 STEP7 定宽 ASC。');
    }
    if (record.name) addToIndex(nameMap, record.name.toUpperCase(), record);
    if (record.address !== undefined) addToIndex(addressMap, record.address, record);
    return record;
  });
  const first = records.find((record): record is AscRecord => typeof record !== 'string');
  if (!first) throw new Error('ASC 没有可用符号记录。');
  return { records, format: first.format, nameMap, addressMap, trailingNewline };
}

function addToIndex<K, V>(index: Map<K, V[]>, key: K, value: V) {
  const entries = index.get(key);
  if (entries) entries.push(value);
  else index.set(key, [value]);
}

function validNewName(name: string): boolean {
  const key = name.toUpperCase();
  return name.length <= SYMBOL_LENGTH && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !RESERVED.has(key)
    && !/^(?:OB|FB|FC|SFB|SFC|DB|UDT|VAT|PIW|PEW|IW|MW|QW)\d+$/.test(key);
}

interface IoPiw {
  address: number;
  name: string;
  description: string;
  source: string;
}

function readAiPoints(workbook: XLSX.WorkBook, sheets: ReadonlySet<string>) {
  const points: IoPiw[] = [];
  const conflicts: string[] = [];
  let skipped = 0;
  let detailSheets = 0;
  for (const name of sheets) {
    const sheet = workbook.Sheets[name];
    if (!sheet?.['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    let foundHeader = false;
    for (let row = range.s.r; row <= range.e.r; row++) {
      const cell = (column: number) => sheet[XLSX.utils.encode_cell({ r: row, c: column })];
      const addressText = getExcelCellString(cell(IO_DETAIL_COLUMNS.ioAddress.index));
      if (!foundHeader) {
        const description = getExcelCellString(cell(IO_DETAIL_COLUMNS.description.index));
        foundHeader = addressText.toUpperCase() === IO_DETAIL_COLUMNS.ioAddress.name.toUpperCase()
          && getExcelCellString(cell(IO_DETAIL_COLUMNS.ioType.index)).toUpperCase() === IO_DETAIL_COLUMNS.ioType.name
          && description.toUpperCase() === IO_DETAIL_COLUMNS.description.name.toUpperCase();
        if (foundHeader) detailSheets++;
        continue;
      }
      if (getExcelCellString(cell(IO_DETAIL_COLUMNS.ioType.index)).toUpperCase() !== 'AI') continue;
      const description = getExcelCellString(cell(IO_DETAIL_COLUMNS.description.index));
      const firstColumn = IO_DETAIL_COLUMNS.tagName.index;
      const lastColumn = IO_DETAIL_COLUMNS.equipmentId.index;
      const struck = Array.from({ length: lastColumn - firstColumn + 1 }, (_, offset) => cell(firstColumn + offset))
        .some(hasExcelCellStrikethrough);
      if (!description || struck) {
        skipped++;
        continue;
      }
      const source = name + '!' + XLSX.utils.encode_cell({ r: row, c: IO_DETAIL_COLUMNS.ioAddress.index });
      const address = getPiwAddress(addressText);
      if (address === undefined || address > MAX_ADDRESS || address % 2 !== 0) {
        conflicts.push(source + ' 的 AI 地址“' + (addressText || '空') + '”须为 PIW0–PIW' + MAX_ADDRESS + ' 内的偶数地址。');
        continue;
      }
      points.push({ address, source, description, name: getExcelCellString(cell(IO_DETAIL_COLUMNS.tagName.index)) });
    }
  }
  if (!detailSheets) throw new Error('所选 PLC 的工作表缺少 J 列 IO、L 列 TYPE 或 P 列 Description 表头。');
  return { points, conflicts, skipped };
}

function encodeGbk(text: string, label: string) {
  const encoded = iconv.encode(text, OUTPUT_ENCODING);
  if (iconv.decode(encoded, OUTPUT_ENCODING) !== text) throw new Error(label + '包含 GBK 无法表示的字符。');
  return encoded;
}

export function generateStep7PiwSymbols(
  source: PiwAscSource,
  workbook: XLSX.WorkBook,
  sheets: ReadonlySet<string>,
) {
  const { points, conflicts, skipped } = readAiPoints(workbook, sheets);
  const duplicates: string[] = [];
  const changes: string[] = [];
  const byAddress = new Map<number, IoPiw[]>();
  const byName = new Map<string, IoPiw[]>();
  for (const point of points) {
    addToIndex(byAddress, point.address, point);
    if (point.name) addToIndex(byName, point.name.toUpperCase(), point);
  }
  const describePoint = (point: IoPiw) => point.source + '（PIW' + point.address + (point.name ? '，' + point.name : '') + '）';
  const describeRecord = (record: AscRecord) => 'ASC 第 ' + record.line + ' 行 ' + record.name
    + (record.address === undefined ? '' : '（' + (record.piw === undefined ? '' : 'PIW') + record.address + '）');
  for (const [address, rows] of byAddress) {
    if (rows.length > 1) duplicates.push('IO-List PIW' + address + ' 重复：' + rows.map(describePoint).join('、'));
  }
  for (const [name, rows] of byName) {
    if (new Set(rows.map(({ address }) => address)).size > 1) {
      duplicates.push('IO-List 符号名 ' + name + ' 对应多个地址：' + rows.map(describePoint).join('、'));
    }
  }
  const additions: IoPiw[] = [];
  const matched = new Map<AscRecord, IoPiw>();
  for (const [address, rows] of byAddress) {
    const occupied = source.addressMap.get(address) ?? [];
    const piw = occupied.filter((record) => record.piw === address);
    if (piw.length > 1) duplicates.push('原表 PIW' + address + ' 重复：' + piw.map(describeRecord).join('、'));
    if (rows.length !== 1 || piw.length > 1) continue;
    const [point] = rows;
    const [record] = piw;
    const proposedName = point.name || (record ? '' : 'AI_PIW_' + address);
    const otherNames = (source.nameMap.get(proposedName.toUpperCase()) ?? []).filter((item) => item !== record);
    if (otherNames.length) {
      conflicts.push(describePoint(point) + ' 的名称 ' + proposedName + ' 与 ' + otherNames.map(describeRecord).join('、') + ' 冲突。');
    }
    if (record) {
      if (point.name && point.name !== record.name) {
        changes.push(describePoint(point) + ' 的名称与 ' + describeRecord(record) + ' 不一致，沿用原符号名。');
      }
      matched.set(record, point);
    } else if (occupied.length) {
      conflicts.push(describePoint(point) + ' 的整数地址已被 ' + occupied.map(describeRecord).join('、') + ' 占用。');
    } else {
      additions.push({ ...point, name: proposedName });
    }
  }
  const plannedNames = new Map<string, IoPiw[]>();
  for (const point of additions) {
    const key = point.name.toUpperCase();
    if (!validNewName(point.name)) {
      conflicts.push(describePoint(point) + ' 的新增符号名须为 1–24 位英文字母、数字或下划线，首字符不能为数字，且不能使用 STEP7 保留字。');
    }
    addToIndex(plannedNames, key, point);
  }
  for (const [name, rows] of plannedNames) {
    if (rows.length > 1 && (byName.get(name)?.length ?? 0) < rows.length) {
      duplicates.push('待新增符号名 ' + name + ' 重复：' + rows.map(describePoint).join('、'));
    }
  }
  const unmatched: string[] = [];
  const summary = { added: 0, updated: 0, unchanged: 0, skipped, recordCount: 0 };
  const truncated = new Set<number>();
  const formatComment = (raw: string, address: number, fixed: boolean) => {
    const text = raw.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/,/g, '，').trim();
    const length = encodeGbk(text, 'PIW' + address + ' 的注释').length;
    if (length <= COMMENT_LENGTH) return fixed ? text + ' '.repeat(COMMENT_LENGTH - length) : text;
    truncated.add(address);
    let result = '';
    let remaining = COMMENT_LENGTH;
    for (const character of text) {
      const size = iconv.encode(character, OUTPUT_ENCODING).length;
      if (size > remaining) break;
      result += character;
      remaining -= size;
    }
    return fixed ? result + ' '.repeat(remaining) : result;
  };
  const lines = source.records.map((record) => {
    if (typeof record === 'string') return record;
    summary.recordCount++;
    let line = record.raw;
    if (record.piw !== undefined) {
      const point = matched.get(record);
      if (!byAddress.has(record.piw)) unmatched.push(describeRecord(record) + ' 没有符合条件的 IO 点位，保留原记录。');
      if (point) {
        try {
          const oldComment = line.slice(record.commentStart).trim();
          const comment = formatComment(point.description, record.piw, record.format === 'fixed');
          if (oldComment !== comment.trim()) {
            changes.push(describePoint(point) + ' 注释变更：“' + oldComment + '” → “' + comment.trim() + '”。');
            summary.updated++;
            line = line.slice(0, record.commentStart) + comment;
          } else {
            summary.unchanged++;
          }
        } catch (error) {
          conflicts.push(describePoint(point) + '：' + (error instanceof Error ? error.message : String(error)));
        }
      }
    }
    try {
      if (record.format === 'fixed' && encodeGbk(line.slice(line.indexOf(',') + 1), record.name).length !== 126) {
        conflicts.push(describeRecord(record) + ' 转为 GBK 后无法保持原表的定宽字段，请先在 STEP7 中以 ANSI 导出。');
      }
    } catch (error) {
      conflicts.push(describeRecord(record) + '：' + (error instanceof Error ? error.message : String(error)));
    }
    return line;
  });
  for (const point of additions) {
    try {
      const comment = formatComment(point.description, point.address, source.format === 'fixed');
      if (source.format === 'columns') {
        lines.push(['126', point.name, 'PIW', String(point.address), 'INT', comment].join(','));
      } else {
        const operand = ('PIW' + String(point.address).padStart(6)).padEnd(12);
        lines.push('126,' + point.name.padEnd(SYMBOL_LENGTH) + operand + 'INT'.padEnd(10) + comment);
      }
    } catch (error) {
      conflicts.push(describePoint(point) + '：' + (error instanceof Error ? error.message : String(error)));
    }
  }
  let bytes: Uint8Array<ArrayBuffer> | null = null;
  if (!conflicts.length && !duplicates.length) {
    try {
      const text = lines.join('\r\n') + (source.trailingNewline || additions.length ? '\r\n' : '');
      bytes = new Uint8Array(encodeGbk(text, '导出符号表'));
      summary.added = additions.length;
    } catch (error) {
      conflicts.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { bytes, ...summary, changes, conflicts, duplicates, unmatched, truncated: [...truncated] };
}
