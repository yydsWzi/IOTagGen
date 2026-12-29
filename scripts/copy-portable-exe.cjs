const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const outputDirectory = path.join(projectRoot, 'dist', 'electron');
const version = packageJson.version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('版本号无效');
const sourcePath = process.argv.includes('--release')
  ? path.join(projectRoot, 'dist', 'release-v' + version, 'publish', `IOTagGen-${version}-Portable.exe`)
  : path.join(outputDirectory, `PLC IO工具 ${version}.exe`);
const fixedPath = path.join(outputDirectory, 'PLC IO工具.exe');

if (!fs.existsSync(sourcePath)) {
  throw new Error(`未找到便携版构建产物：${sourcePath}`);
}

const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function checkPath(file) {
  if (fs.realpathSync(file) !== file || !file.startsWith(projectRoot + path.sep)) {
    throw new Error('路径必须位于本项目内且不能是链接：' + file);
  }
}
checkPath(sourcePath);
fs.mkdirSync(outputDirectory, { recursive: true });
checkPath(outputDirectory);
if (process.platform === 'win32') {
  const actual = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '(Get-Item -LiteralPath $env:IOTAGGEN_SOURCE).VersionInfo.ProductVersion'],
  { env: { ...process.env, IOTAGGEN_SOURCE: sourcePath }, windowsHide: true, encoding: 'utf8' }).trim();
  if (actual !== version) throw new Error(`便携版文件版本 ${actual} 与项目版本 ${version} 不符`);
}
const expected = sha256(sourcePath);
if (fs.existsSync(fixedPath)) {
  checkPath(fixedPath);
  if (fs.statSync(fixedPath).nlink !== 1) throw new Error('固定 EXE 不是独立文件');
  const previous = sha256(fixedPath);
  if (previous !== expected) {
    const backup = path.join(projectRoot, 'trash', 'portable-before-v' + version, previous, path.basename(fixedPath));
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    checkPath(path.dirname(backup));
    if (!fs.existsSync(backup)) fs.copyFileSync(fixedPath, backup, fs.constants.COPYFILE_EXCL);
    checkPath(backup);
    if (sha256(backup) !== previous) throw new Error('原便携版备份校验失败');
    console.log('已保留原便携版：' + backup);
  }
}
// 同目录暂存并验证后再替换，避免复制失败时快捷方式指向不完整的文件。
if (!fs.existsSync(fixedPath) || sha256(fixedPath) !== expected) {
  const stage = path.join(outputDirectory, `.portable-${version}-${process.pid}.tmp`);
  fs.copyFileSync(sourcePath, stage, fs.constants.COPYFILE_EXCL);
  if (sha256(stage) !== expected) throw new Error('便携版副本校验失败');
  fs.renameSync(stage, fixedPath);
}
if (sha256(fixedPath) !== expected) throw new Error('固定 EXE 与发布附件不一致');
console.log(`固定便携版 v${version}：${fixedPath}\nSHA-256 ${expected}`);
