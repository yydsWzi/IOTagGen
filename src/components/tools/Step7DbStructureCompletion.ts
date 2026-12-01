export interface DbStructureAssignment {
  name: string;
  dbNumber: number;
}

interface StructureTemplate {
  name: string;
  declaration: string[];
  initialization: string[];
}

interface ParsedDbBlock {
  dbNumber: number;
  start: number;
  end: number;
  begin: number;
  outerStructEnd: number;
  names: string[];
}

interface CompletionSyntax {
  declarationName: (line: string) => string | null;
  declarationEnd: (lines: string[], start: number, blockEnd: number) => number;
  chooseTemplate: (targetName: string, templates: StructureTemplate[]) => StructureTemplate | undefined;
}

export interface DbStructureCompletionResult {
  text: string;
  added: string[];
  ignoredDbNumbers: number[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceIdentifier(lines: string[], source: string, target: string): string[] {
  const pattern = new RegExp(`\\b${escapeRegExp(source)}\\b`, 'g');
  return lines.map((line) => line.replace(pattern, target));
}

function parseDbNumber(value: string, context: string): number {
  const match = value.trim().match(/^DB\s*(\d+)(?:\s*-\s*\d+)?$/i);
  if (!match) throw new Error(`${context} 必须为 DB编号 或 DB编号-起始字节，例如 DB100-8`);
  return Number(match[1]);
}

export function parseCommunicationDbNumber(value: string, context: string): number {
  return parseDbNumber(value, context);
}

function parseBlocks(lines: string[], syntax: CompletionSyntax): ParsedDbBlock[] {
  const blocks: ParsedDbBlock[] = [];
  for (let start = 0; start < lines.length; start++) {
    const dbMatch = lines[start].match(/^\s*DATA_BLOCK\s+DB\s+(\d+)\s*$/i);
    if (!dbMatch) continue;
    let end = start + 1;
    while (end < lines.length && !/^\s*END_DATA_BLOCK\s*$/i.test(lines[end])) end++;
    if (end >= lines.length) throw new Error(`DB ${dbMatch[1]} 缺少 END_DATA_BLOCK`);
    const begin = lines.findIndex((line, index) => index > start && index < end && /^\s*BEGIN\s*$/i.test(line));
    if (begin < 0) throw new Error(`DB ${dbMatch[1]} 缺少 BEGIN`);
    let outerStructEnd = -1;
    for (let row = begin - 1; row > start; row--) {
      if (/^\s*END_STRUCT\s*;\s*$/i.test(lines[row])) { outerStructEnd = row; break; }
    }
    if (outerStructEnd < 0) throw new Error(`DB ${dbMatch[1]} 缺少外层 END_STRUCT`);
    const names: string[] = [];
    for (let row = start + 1; row < outerStructEnd; row++) {
      const name = syntax.declarationName(lines[row]);
      if (name) names.push(name);
    }
    blocks.push({ dbNumber: Number(dbMatch[1]), start, end, begin, outerStructEnd, names });
    start = end;
  }
  return blocks;
}

/** Add only missing declarations and matching BEGIN assignments inside existing DATA_BLOCK boundaries. */
export function completeExistingDbStructures(
  text: string,
  assignments: DbStructureAssignment[],
  syntax: CompletionSyntax,
): DbStructureCompletionResult {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const sourceLines = text.split(/\r?\n/);
  const blocks = parseBlocks(sourceLines, syntax);
  const blockByDb = new Map(blocks.map((block) => [block.dbNumber, block]));
  const sourceOwner = new Map<string, number>();
  const templates: StructureTemplate[] = [];

  for (const block of blocks) {
    for (let row = block.start + 1; row < block.outerStructEnd; row++) {
      const name = syntax.declarationName(sourceLines[row]);
      if (!name) continue;
      const key = name.toUpperCase();
      if (sourceOwner.has(key)) throw new Error(`源码结构体名称重复：${name}`);
      sourceOwner.set(key, block.dbNumber);
      const declarationEnd = syntax.declarationEnd(sourceLines, row, block.outerStructEnd);
      if (declarationEnd < row || declarationEnd >= block.outerStructEnd) {
        throw new Error(`DB ${block.dbNumber} 的 ${name} 声明不完整`);
      }
      const initialization = sourceLines.slice(block.begin + 1, block.end)
        .filter((line) => new RegExp(`^\\s*${escapeRegExp(name)}\\s*\\.`, 'i').test(line));
      if (initialization.length === 0) throw new Error(`DB ${block.dbNumber} 的 ${name} 缺少 BEGIN 初值模板`);
      templates.push({ name, declaration: sourceLines.slice(row, declarationEnd + 1), initialization });
      row = declarationEnd;
    }
  }

  const requested = new Map<string, DbStructureAssignment>();
  for (const assignment of assignments) {
    const key = assignment.name.toUpperCase();
    const previous = requested.get(key);
    if (previous && previous.dbNumber !== assignment.dbNumber) {
      throw new Error(`通讯点表结构体 ${assignment.name} 同时归属 DB${previous.dbNumber} 和 DB${assignment.dbNumber}`);
    }
    requested.set(key, assignment);
    const owner = sourceOwner.get(key);
    if (owner !== undefined && owner !== assignment.dbNumber) {
      throw new Error(`结构体 ${assignment.name} 在源码 DB${owner}，但通讯点表指定为 DB${assignment.dbNumber}`);
    }
  }

  const ignoredDbNumbers = Array.from(new Set(assignments
    .filter((assignment) => !blockByDb.has(assignment.dbNumber))
    .map((assignment) => assignment.dbNumber))).sort((a, b) => a - b);

  const output = [...sourceLines];
  const added: string[] = [];
  const assignmentsByDb = new Map<number, DbStructureAssignment[]>();
  for (const assignment of assignments) {
    if (sourceOwner.has(assignment.name.toUpperCase())) continue;
    const list = assignmentsByDb.get(assignment.dbNumber) || [];
    list.push(assignment);
    assignmentsByDb.set(assignment.dbNumber, list);
  }

  for (const block of [...blocks].sort((a, b) => b.start - a.start)) {
    const missing = assignmentsByDb.get(block.dbNumber) || [];
    if (missing.length === 0) continue;
    const declarationLines: string[] = [];
    const initializationLines: string[] = [];
    for (const assignment of missing) {
      const template = syntax.chooseTemplate(assignment.name, templates);
      if (!template) throw new Error(`无法为 ${assignment.name} 找到相同结构的声明和初值模板`);
      declarationLines.push(...replaceIdentifier(template.declaration, template.name, assignment.name));
      initializationLines.push(...replaceIdentifier(template.initialization, template.name, assignment.name));
      added.push(assignment.name);
    }
    output.splice(block.outerStructEnd, 0, ...declarationLines);
    output.splice(block.end + declarationLines.length, 0, ...initializationLines);
  }

  return { text: output.join(newline), added, ignoredDbNumbers };
}

export function singleLineDeclarationEnd(_lines: string[], start: number): number {
  return start;
}

export function nestedStructDeclarationEnd(lines: string[], start: number, blockEnd: number): number {
  for (let row = start + 1; row < blockEnd; row++) {
    if (/^\s*END_STRUCT\s*;\s*(?:\/\/.*)?$/i.test(lines[row])) return row;
  }
  return -1;
}
