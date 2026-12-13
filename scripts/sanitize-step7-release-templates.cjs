const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');

const templateAssets = [
  { name: '400H', pattern: /^模版程序-SCADA-CPU通讯点表STEP7-[\w-]+\.xlsx$/ },
  { name: '1500H', pattern: /^CPU通讯点表1500首个sheet-[\w-]+\.xlsx$/ },
];
const workbookPath = 'xl/workbook.xml';
const workbookRelationships = 'xl/_rels/workbook.xml.rels';
const packageRelationships = '_rels/.rels';
const contentTypes = '[Content_Types].xml';
const descriptorPaths = [workbookPath, workbookRelationships, packageRelationships, contentTypes];
const removedPart = /^(?:docProps|xl\/externalLinks)\//i;
const externalBookReference = /\[\d+\]|\[[^\]\r\n]+\.xls[a-z]*\]/i;

function isInside(directory, candidate) {
  const relative = path.relative(directory, candidate);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function findRendererAssets(rendererArgument) {
  const root = await fs.realpath(path.resolve(__dirname, '..'));
  const dist = path.join(root, 'dist');
  const renderer = path.resolve(rendererArgument);
  assert(isInside(dist, renderer), '请选择项目 dist 下的构建输出目录');
  const assets = path.join(renderer, 'assets');
  let directory = root;
  for (const name of path.relative(root, assets).split(path.sep)) {
    directory = path.join(directory, name);
    assert((await fs.lstat(directory)).isDirectory(), '资源目录必须是项目中的实际目录');
  }

  const files = await fs.readdir(assets, { withFileTypes: true });
  return Promise.all(templateAssets.map(async ({ name, pattern }) => {
    const matches = files.filter((file) => pattern.test(file.name));
    assert(matches.length === 1 && matches[0].isFile(), `${name} 必须恰好匹配一个模板文件`);
    const filename = path.join(assets, matches[0].name);
    assert((await fs.lstat(filename)).nlink === 1, `${name} 模板必须是独立文件`);
    return { name, filename };
  }));
}

function xmlText(text) {
  const entities = { amp: '&', gt: '>', lt: '<', apos: "'", quot: '"' };
  return text.replace(/&(#x[\da-fA-F]+|#\d+|amp|gt|lt|apos|quot);/g, (_, entity) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(parseInt(entity.slice(1), 10));
    return entities[entity];
  });
}

function xmlAttribute(tag, name) {
  const attribute = tag.match(new RegExp(`\\s${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`));
  return attribute ? xmlText(attribute[2]) : '';
}

async function verifyFormulaDependencies(template, descriptors) {
  const definedNames = Array.from(descriptors[workbookPath].matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g));
  const externalNames = definedNames.filter(([, , value]) => externalBookReference.test(xmlText(value)));
  const removedNames = externalNames.map(([, tag]) => xmlAttribute(tag, 'name').toLowerCase());
  assert(removedNames.every(Boolean), '无法识别外部定义名称');

  function hasExternalDependency(value) {
    const formula = xmlText(value).toLowerCase();
    return externalBookReference.test(formula) || removedNames.some((name) => formula.includes(name));
  }

  for (const [, , value] of definedNames.filter((name) => !externalNames.includes(name))) {
    assert(!hasExternalDependency(value), '保留的定义名称依赖外部工作簿');
  }
  // Cell formulas, conditional formatting and validation rules can reference workbook names.
  for (const entry of Object.values(template.files).filter((part) => !part.dir && /^xl\/(worksheets|charts|tables)\/.*\.xml$/i.test(part.name))) {
    const xml = await entry.async('string');
    const formulas = xml.matchAll(/<((?:[\w-]+:)?(?:f|formula\d*|calculatedColumnFormula|totalsRowFormula))\b[^>]*>([^<]*)<\/\1>/gi);
    for (const [, , value] of formulas) {
      assert(!hasExternalDependency(value), '工作表、图表或表格的公式依赖外部工作簿');
    }
  }
  return externalNames.map(([tag]) => tag);
}

function dropXmlEntries(xml, tagName, shouldRemove) {
  return xml.replace(new RegExp(`<${tagName}\\b[^>]*\\/\\s*>`, 'g'), (tag) => shouldRemove(tag) ? '' : tag);
}

async function sanitizeTemplate(input) {
  const original = await JSZip.loadAsync(input, { checkCRC32: true });
  const sanitized = await JSZip.loadAsync(input);
  const descriptors = Object.fromEntries(await Promise.all(descriptorPaths.map(async (part) => {
    const file = original.file(part);
    assert(file, `模板缺少 ${part}`);
    return [part, await file.async('string')];
  })));
  const externalNames = await verifyFormulaDependencies(original, descriptors);

  let workbook = descriptors[workbookPath].replace(/<externalReferences(?:\s[^>]*)?>[\s\S]*?<\/externalReferences>/g, '');
  for (const tag of externalNames) workbook = workbook.replace(tag, '');
  assert(!/<(?:\w+:)?externalReferences?\b/i.test(workbook) && !externalBookReference.test(workbook), '模板仍含外部工作簿引用');
  sanitized.file(workbookPath, workbook);

  for (const part of [workbookRelationships, packageRelationships]) {
    const relationships = dropXmlEntries(descriptors[part], 'Relationship', (tag) => {
      const type = xmlAttribute(tag, 'Type');
      const target = xmlAttribute(tag, 'Target').replace(/^\//, '');
      return /\/(?:externalLink|core-properties|extended-properties|custom-properties)$/i.test(type)
        || removedPart.test(target) || /^externalLinks\//i.test(target);
    });
    sanitized.file(part, relationships);
  }

  const types = dropXmlEntries(descriptors[contentTypes], 'Override', (tag) =>
    removedPart.test(xmlAttribute(tag, 'PartName').replace(/^\//, '')),
  );
  sanitized.file(contentTypes, types);
  sanitized.remove('docProps');
  sanitized.remove('xl/externalLinks');

  const output = await sanitized.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const verified = await JSZip.loadAsync(output, { checkCRC32: true });
  const expectedParts = Object.keys(original.files).filter((part) => !removedPart.test(part)).sort();
  const verifiedParts = Object.keys(verified.files).sort();
  assert.deepStrictEqual(verifiedParts, expectedParts, '模板部件清单发生意外变动');

  for (const part of verifiedParts) {
    if (verified.files[part].dir) continue;
    if (part.endsWith('.rels') || part === contentTypes) {
      const xml = await verified.files[part].async('string');
      assert(!/TargetMode\s*=\s*["']External["']|(?:docProps|externalLinks)\//i.test(xml), '模板仍含外部关系或文档属性引用');
    }
    if (!descriptorPaths.includes(part)) {
      // Compare the actual bytes rather than a second Excel export, which can change formatting.
      const [before, after] = await Promise.all([original.files[part].async('nodebuffer'), verified.files[part].async('nodebuffer')]);
      assert(before.equals(after), `模板部件 ${part} 内容发生变动`);
    }
  }
  return output;
}

async function main() {
  assert(process.argv.length === 3, '用法：node scripts/sanitize-step7-release-templates.cjs <renderer 构建目录>');
  const assets = await findRendererAssets(process.argv[2]);
  // Prepare and verify both archives before touching either release file.
  const sanitized = await Promise.all(assets.map(async ({ name, filename }) => {
    try {
      const input = await fs.readFile(filename);
      return { name, filename, output: await sanitizeTemplate(input) };
    } catch (error) {
      throw new Error(`${name} 清理失败。${error.message}`);
    }
  }));
  for (const { name, filename, output } of sanitized) {
    await fs.writeFile(filename, output);
    assert(output.equals(await fs.readFile(filename)), `${name} 写入验证失败`);
    console.log(`${name} 已清理外部链接和文档属性，工作表及样式部件通过字节校验。`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { sanitizeTemplate };
