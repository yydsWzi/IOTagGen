const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const idPattern = /^\d{17}-[a-f0-9-]{36}$/;
const filePattern = /^\d{17}-[a-f0-9-]{36}\.json$/;
const summaryPrefix = '{"summary":';
const sessionId = randomUUID();

function parseSummary(line, id) {
  if (!line.startsWith(summaryPrefix) || !line.endsWith(',')) throw new Error('事件摘要无效');
  const summary = JSON.parse(line.slice(summaryPrefix.length, -1));
  if (summary?.id !== id || !['sessionId', 'time', 'area', 'action', 'message', 'version'].every(key => typeof summary[key] === 'string')
      || !['running', 'completed', 'failed', 'blocked', 'cancelled', 'warning', 'info'].includes(summary.status)
      || !['desktop', 'browser'].includes(summary.runtime) || !Number.isFinite(Date.parse(summary.time))) {
    throw new Error('事件摘要无效');
  }
  return summary;
}

function createEventStore(directory, fileSystem = fs) {
  const filePath = id => {
    if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('事件编号无效');
    return path.join(directory, id + '.json');
  };
  const temporaryPath = destination => destination + '.' + randomUUID() + '.tmp';
  const validate = (id, content) => {
    if (typeof content !== 'string') throw new Error('事件内容无效');
    parseSummary(content.slice(0, content.indexOf('\n')), id);
  };
  async function save(id, content) {
    const destination = filePath(id);
    validate(id, content);
    await fileSystem.promises.mkdir(directory, { recursive: true });
    const temporary = temporaryPath(destination);
    await fileSystem.promises.writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' });
    try { await fileSystem.promises.rename(temporary, destination); }
    catch (error) { await fileSystem.promises.unlink(temporary).catch(() => {}); throw error; }
  }
  function saveSync(id, content) {
    const destination = filePath(id);
    validate(id, content);
    fs.mkdirSync(directory, { recursive: true });
    const temporary = temporaryPath(destination);
    fs.writeFileSync(temporary, content, { encoding: 'utf8', flag: 'wx' });
    try { fs.renameSync(temporary, destination); }
    catch (error) { try { fs.unlinkSync(temporary); } catch {} throw error; }
  }
  async function list() {
    let entries;
    try { entries = await fileSystem.promises.readdir(directory, { withFileTypes: true }); }
    catch (error) {
      if (error.code === 'ENOENT') return { items: [], bytes: 0, unreadable: 0, directory };
      throw error;
    }
    const files = entries.filter(entry => entry.isFile() && filePattern.test(entry.name))
      .map(entry => entry.name).sort().reverse();
    const items = [];
    let unreadable = 0;
    let bytes = 0;
    const readHeader = async name => {
      const handle = await fileSystem.promises.open(path.join(directory, name), 'r');
      try {
        const stat = await handle.stat();
        bytes += stat.size;
        const buffer = Buffer.alloc(16384);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        const newline = buffer.indexOf(10);
        if (newline < 0 || newline >= bytesRead) throw new Error('找不到事件摘要');
        return { ...parseSummary(buffer.toString('utf8', 0, newline), name.slice(0, -5)),
          bytes: stat.size, modifiedMs: stat.mtimeMs };
      } finally { await handle.close(); }
    };
    for (let i = 0; i < files.length; i += 32) {
      const headers = await Promise.allSettled(files.slice(i, i + 32).map(readHeader));
      for (const entry of headers) {
        if (entry.status === 'fulfilled') items.push(entry.value);
        else unreadable++;
      }
    }
    return { items, unreadable, bytes, directory };
  }
  async function read(id) {
    const target = filePath(id);
    if (!(await fileSystem.promises.lstat(target)).isFile()) throw new Error('找不到对应的事件文件');
    return fileSystem.promises.readFile(target, 'utf8');
  }
  async function remove(targets) {
    if (!Array.isArray(targets)) throw new Error('事件清理范围无效');
    const paths = targets.map(item => filePath(item.id));
    const removed = [];
    // 只处理用户确认过的快照，期间新建、替换或更新的文件保留。
    for (let i = 0; i < paths.length; i += 32) {
      await Promise.allSettled(paths.slice(i, i + 32).map(async (target, index) => {
        const item = targets[i + index];
        const stat = await fileSystem.promises.lstat(target);
        if (!stat.isFile() || stat.size !== item.bytes || stat.mtimeMs !== item.modifiedMs) return;
        await fileSystem.promises.unlink(target);
        removed.push(item.id);
      }));
    }
    return removed;
  }
  return { save, saveSync, read, list, remove, directory };
}

function makeDesktopEvent(version, action, status, message, details) {
  const time = new Date().toISOString();
  const id = time.replace(/\D/g, '') + '-' + randomUUID();
  const summary = { id, sessionId, time, area: '桌面系统', action, status,
    message: String(message).slice(0, 800), version, runtime: 'desktop' };
  const steps = [{ time, label: message, details }];
  return { id, content: summaryPrefix + JSON.stringify(summary) + ',\n"format":"iotaggen-event-v1","steps":' + JSON.stringify(steps, null, 2) + '}\n' };
}

module.exports = { createEventStore, makeDesktopEvent };
