const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { buildSync } = require('esbuild');
const JSZip = require('jszip');

const { outputFiles } = buildSync({
  stdin: { contents: "export * from './eventTypes'; export * from './eventExport'; export * from './appEvents';",
    resolveDir: resolve(__dirname, '..', 'src/lib') },
  bundle: true, packages: 'external', platform: 'node', write: false,
});
const compiled = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(compiled, compiled.exports, require);
const { encodeEventFile, parseEventFile, filterEvents, emptyFilters, cleanupCutoff, buildEventArchive } = compiled.exports;
const { createEventStore, makeDesktopEvent } = require('../electron/eventStore');
const event = {
  format: 'iotaggen-event-v1',
  summary: { id: '20261226123456789-12345678-1234-4234-8234-123456789abc',
    sessionId: 'session-test', time: '2026-12-26T12:34:56.789Z',
    area: '电力拉线表', action: '导出', status: 'failed', message: 'sheet name invalid',
    version: '1.14.0', runtime: 'desktop', durationMs: 31 },
  steps: [{ time: '2026-12-26T12:34:56.790Z', label: '序列化失败',
    details: { error: { message: 'Worksheet name invalid', stack: 'Error: invalid\n at writer' }, rows: [1, 2] } }],
};

const text = encodeEventFile(event);
const opened = parseEventFile(text);
assert.deepEqual(opened, event);
assert.ok(text.indexOf('"summary":') < text.indexOf('"steps":'));
assert.throws(() => parseEventFile('{broken'), /JSON/);
assert.throws(() => parseEventFile(JSON.stringify({ ...event, summary: { ...event.summary, id: '../secrets' } })),
  /受支持/);
assert.throws(() => parseEventFile(JSON.stringify({ ...event, format: 'other' })), /受支持/);

const files = new Map();
const stat = target => ({ isFile: () => files.has(target), size: Buffer.byteLength(files.get(target)), mtimeMs: 100 });
const fakeFs = { promises: {
  mkdir: async () => {},
  writeFile: async (target, content) => { files.set(target, content); },
  rename: async (source, destination) => { files.set(destination, files.get(source)); files.delete(source); },
  unlink: async target => { files.delete(target); },
  readdir: async () => [...files.keys()].map(target => ({ name: target.split(/[\\/]/).at(-1), isFile: () => true })),
  open: async target => {
    const bytes = Buffer.from(files.get(target), 'utf8');
    return { stat: async () => stat(target), read: async buffer => { bytes.copy(buffer); return { bytesRead: bytes.length }; }, close: async () => {} };
  },
  lstat: async target => stat(target),
  readFile: async target => files.get(target),
} };

async function checkLocalStore() {
  const directory = 'memory/events';
  const store = createEventStore(directory, fakeFs);
  await store.save(event.summary.id, text);
  assert.equal((await store.list()).items[0].id, event.summary.id);
  assert.equal((await store.list()).bytes, Buffer.byteLength(text));
  assert.equal((await store.list()).unreadable, 0);
  assert.equal(await store.read(event.summary.id), text);
  await assert.rejects(store.read('../outside'), /编号无效/);
  await assert.rejects(store.save('20261226123456789-bad-id', text), /编号无效/);

  const corruptId = '20261226123456789-12345678-1234-4234-8234-123456789abd';
  files.set(require('node:path').join(directory, corruptId + '.json'), '{corrupt summary\n');
  const snapshot = await store.list();
  assert.equal(snapshot.unreadable, 1);
  assert.equal(snapshot.bytes, Buffer.byteLength(text + '{corrupt summary\n'));
  await assert.rejects(store.remove([...snapshot.items, { id: '../outside' }]), /编号无效/);
  assert.deepEqual(await store.remove([{ ...snapshot.items[0], modifiedMs: 101 }]), []);
  assert.deepEqual(await store.remove([{ ...snapshot.items[0], bytes: 0 }]), []);

  const desktop = makeDesktopEvent('1.14.0', '应用启动', 'info', '已启动');
  assert.doesNotThrow(() => parseEventFile(desktop.content));
  await store.save(desktop.id, desktop.content);
  assert.deepEqual(await store.remove(snapshot.items), [event.summary.id]);
  assert.equal((await store.list()).unreadable, 1);
  assert.equal((await store.list()).items[0].id, desktop.id);
  console.log('Application event format and local storage checks passed.');
}

async function checkExport() {
  const now = new Date(2024, 2, 31, 12, 34);
  assert.equal(cleanupCutoff('month', now), new Date(2024, 1, 29, 12, 34).getTime());
  assert.equal(cleanupCutoff(3, now), new Date(2024, 2, 28, 12, 34).getTime());
  assert.equal(cleanupCutoff(7, now), new Date(2024, 2, 24, 12, 34).getTime());
  assert.equal(cleanupCutoff('all', now), Infinity);
  const items = Array.from({ length: 62 }, (_, i) => {
    const time = new Date(now.getTime() + (i - 1) * 1000 + (i === 60 ? 999 : 0)).toISOString();
    return { ...event.summary, time, bytes: 812, id: time.replace(/\D/g, '') + event.summary.id.slice(17),
      status: i === 3 ? 'completed' : 'failed', area: i === 4 ? '系统' : '电力拉线表' };
  });
  const filters = { query: 'INVALID', area: '电力拉线表', status: 'failed', from: '2024-03-31T12:34', to: '2024-03-31T12:34' };
  const checked = new Set([0, 1, 3, 4, 60, 61].map(i => items[i].id));
  const { matches, selected } = filterEvents([...items].reverse(), filters, checked);
  assert.equal(matches.length, 58);
  assert.deepEqual(selected, [items[60], items[1]]);
  assert.equal(filterEvents(items, { ...filters, from: '2024-03-31T12:35' }, checked).matches.length, 0);
  assert.equal(filterEvents(items, emptyFilters, checked).matches.length, 62);
  const read = async id => {
    const { bytes, ...summary } = items.find(item => item.id === id);
    const entry = structuredClone(event);
    entry.steps[0].details.token = 'private';
    return { ...entry, summary };
  };
  const noop = () => {};
  for (const [scope, targets] of [['filtered', matches], ['checked', selected]]) {
    const data = await buildEventArchive(targets, filters, scope, '复现步骤', noop, read);
    const zip = await JSZip.loadAsync(data, { checkCRC32: true });
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    assert.equal(manifest.scope, scope);
    assert.equal(manifest.count, targets.length);
    assert.deepEqual(manifest.filters, filters);
    assert.equal(manifest.note, '复现步骤');
    assert.deepEqual(manifest.entries.map(entry => entry.summary.id), targets.map(item => item.id).reverse());
    assert.equal(zip.file(/^events\/.*\.json$/).length, targets.length);
    assert.match(await zip.file('timeline.txt').async('string'), /电力拉线表/);
    for (const entry of manifest.entries) {
      const opened = parseEventFile(await zip.file(entry.file).async('string'));
      assert.deepEqual(opened.summary, entry.summary);
      assert.deepEqual(opened.steps[0].details.rows, [1, 2]);
      assert.equal(opened.steps[0].details.token, '[已隐藏]');
    }
  }
  await assert.rejects(buildEventArchive([], filters, 'checked', '', noop, read), /没有可导出/);
  await assert.rejects(buildEventArchive(selected, filters, 'checked', '', noop, async () => event), /摘要已更新/);
  await assert.rejects(buildEventArchive(selected, filters, 'checked', '', noop, async () => { throw Error('损坏'); }),
    /events\/.*\.json.*损坏/);
  console.log('Event archive, time boundaries, multi-page filters, selection and cleanup checks passed.');
}

async function checkBrowserStorage() {
  const { beginEvent, listEvents, readEvent, removeEvents } = compiled.exports;
  const stores = { summaries: new Map(), files: new Map() };
  const request = result => {
    const req = { result };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  };
  // 使用独立内存库检查浏览器写入、旧版摘要兼容和清理，不接触用户历史。
  global.window = {};
  global.indexedDB = { open: () => request({
    transaction: () => {
      const tx = { objectStore: name => {
        const store = stores[name];
        return {
          put: (item, key) => store.set(key ?? item.id, structuredClone(item)),
          get: key => request(structuredClone(store.get(key))),
          getAll: () => request(structuredClone([...store.values()])),
          delete: key => store.delete(key),
        };
      } };
      setImmediate(() => tx.oncomplete?.());
      return tx;
    },
  }) };
  const run = beginEvent('测试导出');
  await run.finish('completed', '完成', { apiKey: 'private', message: 'test' });
  assert.equal((await readEvent(run.id)).steps[0].details.apiKey, '[已隐藏]');
  stores.summaries.set(event.summary.id, event.summary);
  stores.files.set(event.summary.id, new Blob([text]));
  const snapshot = await listEvents();
  assert.equal(snapshot.bytes, Buffer.byteLength(text) + stores.files.get(run.id).size);
  const data = await buildEventArchive(snapshot.items, emptyFilters, 'filtered', '', () => {});
  const zip = await JSZip.loadAsync(data, { checkCRC32: true });
  assert.equal(zip.file(/^events\/.*\.json$/).length, 2);
  stores.summaries.get(run.id).modifiedMs++;
  assert.deepEqual(await removeEvents(snapshot.items), [event.summary.id]);
  assert.deepEqual([...stores.files.keys()], [run.id]);
  assert.deepEqual([...stores.summaries.keys()], [run.id]);
  console.log('Browser event storage and legacy event export checks passed.');
}

checkLocalStore().then(checkExport).then(checkBrowserStorage).catch(error => { console.error(error); process.exitCode = 1; });
