const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const outputDirectory = path.join(projectRoot, 'dist', 'electron');
const versionedName = `PLC IO工具 ${packageJson.version}.exe`;
const sourcePath = path.join(outputDirectory, versionedName);
const fixedPath = path.join(outputDirectory, 'PLC IO工具.exe');

if (!fs.existsSync(sourcePath)) {
  throw new Error(`未找到便携版构建产物：${sourcePath}`);
}

fs.copyFileSync(sourcePath, fixedPath);
console.log(`已生成本地固定名称便携版：${fixedPath}`);
