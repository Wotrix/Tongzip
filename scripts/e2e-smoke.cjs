#!/usr/bin/env node
/**
 * TongZip 端到端冒烟(引擎 + 落盘交叉校验)
 *
 * 做法:起一个带调试端口的 Electron,经渲染层 window.tz 真实调用主进程引擎,
 *      再用 Node 的 SHA-256 与 Windows 自带解压器交叉验证产物。
 * 覆盖:压制 zip → 完整性测试 → 自解压 → 外部解压器读取(中文名 UTF-8) →
 *      解 Windows 压出的包 → 7z → 带密码 zip(对/错密码) → 部分条目解压。
 *
 * 用法:npm run smoke:e2e   (需先 npm run build)
 * 退出码:0 全通过;1 有失败项。
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const PORT = 9333;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tongzip-smoke-'));
const SRC = path.join(TMP, 'src');
const PASS = [];
const FAIL = [];
const ok = (name, cond, extra = '') => (cond ? PASS : FAIL).push(`${name}${extra ? ' · ' + extra : ''}`);

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const walk = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => d.isDirectory() ? walk(path.join(dir, d.name), base) : [path.relative(base, path.join(dir, d.name))]);

const PS_ENV = { ...process.env, PSModulePath: '' };

function makeFixture() {
  fs.mkdirSync(path.join(SRC, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(SRC, 'a.txt'), 'hello tongzip 纯文本测试\r\nsecond line', 'utf8');
  fs.writeFileSync(path.join(SRC, '中文名.txt'), '中文文件名与内容,用于校验编码', 'utf8');
  fs.writeFileSync(path.join(SRC, 'sub', 'nested.md'), '# nested\n- item', 'utf8');
  const blob = Buffer.alloc(153600);
  for (let i = 0; i < blob.length; i++) blob[i] = Math.floor(Math.random() * 256);
  fs.writeFileSync(path.join(SRC, 'sub', 'blob.bin'), blob);
  execFileSync('powershell', ['-NoProfile', '-Command',
    `Compress-Archive -Path '${SRC}\\*' -DestinationPath '${path.join(TMP, 'foreign.zip')}' -Force`], { stdio: 'ignore', env: PS_ENV });
}

async function waitPort() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('调试端口未就绪(窗口是否被单实例拦截?)');
}

function connect(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id; pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  return { ws, send, ready: new Promise((r) => (ws.onopen = r)) };
}

const RUNNER = (tmp) => `(async () => {
  const ROOT = ${JSON.stringify(tmp)};
  const out = [];
  const wait = (taskId) => new Promise((res) => {
    let settled = false;
    const off = window.tz.onProgress((ev) => {
      if (ev.taskId !== taskId) return;
      if (ev.status !== 'running' && !settled) { settled = true; off(); res({ status: ev.status, code: ev.code || '', message: ev.message || '' }); }
    });
    setTimeout(() => { if (!settled) { settled = true; off(); res({ status: 'timeout' }); } }, 40000);
  });
  const push = (k, v) => out.push([k, v]);

  // 1) 压缩 zip
  const c = await window.tz.compress({ sources: [ROOT + '\\\\src'], output: ROOT + '\\\\out.zip', format: 'zip', level: 5, dict: '16m', solid: 'off', multiThread: true });
  if (!c.ok) { push('compress', 'FAIL ' + c.message); return JSON.stringify(out); }
  push('compress', await wait(c.data.taskId));

  // 2) 列目录 + 完整性测试
  const l = await window.tz.listArchive(ROOT + '\\\\out.zip');
  push('list', l.ok ? { type: l.data.type, n: l.data.entries.length } : 'FAIL ' + l.message);
  const t = await window.tz.test(ROOT + '\\\\out.zip');
  if (t.ok) push('test', await wait(t.data.taskId));

  // 3) 自解压
  const x = await window.tz.extract({ archive: ROOT + '\\\\out.zip', dest: ROOT + '\\\\x-zip', overwrite: 'overwrite' });
  if (x.ok) push('extract.zip', await wait(x.data.taskId));

  // 4) 解 Windows 资源管理器压出的包
  const fx = await window.tz.extract({ archive: ROOT + '\\\\foreign.zip', dest: ROOT + '\\\\x-foreign', overwrite: 'overwrite' });
  if (fx.ok) push('extract.foreign', await wait(fx.data.taskId));

  // 5) 7z
  const s7 = await window.tz.compress({ sources: [ROOT + '\\\\src'], output: ROOT + '\\\\out.7z', format: '7z', level: 5, dict: '16m', solid: 'off', multiThread: true });
  if (s7.ok) {
    push('compress.7z', await wait(s7.data.taskId));
    const x7 = await window.tz.extract({ archive: ROOT + '\\\\out.7z', dest: ROOT + '\\\\x-7z', overwrite: 'overwrite' });
    if (x7.ok) push('extract.7z', await wait(x7.data.taskId));
  }

  // 6) 带密码 zip:对密码 / 错密码
  const p = await window.tz.compress({ sources: [ROOT + '\\\\src'], output: ROOT + '\\\\pw.zip', format: 'zip', level: 5, dict: '16m', solid: 'off', multiThread: true, password: 'Tz#2026a' });
  if (p.ok) {
    push('compress.pw', await wait(p.data.taskId));
    const px = await window.tz.extract({ archive: ROOT + '\\\\pw.zip', dest: ROOT + '\\\\x-pw', overwrite: 'overwrite', password: 'Tz#2026a' });
    if (px.ok) push('extract.pw', await wait(px.data.taskId));
    const bad = await window.tz.extract({ archive: ROOT + '\\\\pw.zip', dest: ROOT + '\\\\x-pw-bad', overwrite: 'overwrite', password: 'wrong-pass' });
    if (bad.ok) push('extract.pw.bad', await wait(bad.data.taskId));

    // 6b) 加密 zip 的目录级编辑:7z 能改头,但没口令无法校验密文,必须在入口索密;
    //     带口令后删除成功,且内容仍加密(不能被顺手解密)
    const noPw = await window.tz.editEntries(ROOT + '\\\\pw.zip', [{ kind: 'delete', path: 'src/sub/nested.md' }]);
    push('edit.pw.nopw', noPw.ok ? 'UNEXPECTED OK' : noPw.code);
    const epw = await window.tz.editEntries(ROOT + '\\\\pw.zip', [{ kind: 'delete', path: 'src/sub/nested.md' }], 'Tz#2026a');
    if (epw.ok) push('edit.pw', await wait(epw.data.taskId)); else push('edit.pw', 'FAIL ' + epw.message);
    const lpw = await window.tz.listArchive(ROOT + '\\\\pw.zip');
    push('edit.pw.list', lpw.ok ? lpw.data.entries.map((x) => x.path) : 'FAIL ' + lpw.message);
    const stillEnc = await window.tz.extract({ archive: ROOT + '\\\\pw.zip', dest: ROOT + '\\\\x-pw-locked', overwrite: 'overwrite', entries: ['src/a.txt'] });
    push('edit.pw.stillEnc', stillEnc.ok ? await wait(stillEnc.data.taskId) : stillEnc.code);
  }

  // 7) 只解一个条目
  const part = await window.tz.extract({ archive: ROOT + '\\\\out.zip', dest: ROOT + '\\\\x-part', overwrite: 'overwrite', entries: ['src/a.txt'] });
  if (part.ok) push('extract.part', await wait(part.data.taskId));

  // 8) 包内编辑:先在独立副本上做,out.zip 保持原样给下面的外部读取用例
  const EC = await window.tz.compress({ sources: [ROOT + '\\\\src'], output: ROOT + '\\\\edit.zip', format: 'zip', level: 5, dict: '16m', solid: 'off', multiThread: true });
  if (!EC.ok) { push('edit.mk', 'FAIL ' + EC.message); return JSON.stringify(out); }
  push('edit.mk', await wait(EC.data.taskId));
  const e1 = await window.tz.editEntries(ROOT + '\\\\edit.zip', [
    { kind: 'rename', from: 'src/a.txt', to: 'src/renamed.txt' },
    { kind: 'delete', path: 'src/sub/nested.md' },
  ]);
  if (e1.ok) push('edit.batch', await wait(e1.data.taskId)); else push('edit.batch', 'FAIL ' + e1.message);
  const l2 = await window.tz.listArchive(ROOT + '\\\\edit.zip');
  push('edit.list', l2.ok ? l2.data.entries.map((x) => x.path) : 'FAIL ' + l2.message);

  // 9) 中文新名(ZIP -mcu=on 回归):改完必须能被外部解压器按正确名字读出
  const e2 = await window.tz.editEntries(ROOT + '\\\\edit.zip', [{ kind: 'rename', from: 'src/中文名.txt', to: 'src/中文二.txt' }]);
  if (e2.ok) push('edit.cjk', await wait(e2.data.taskId)); else push('edit.cjk', 'FAIL ' + e2.message);

  // 10) 撞名必须被前置校验挡住(7z rn 撞名不报错,只能靠自己查重)
  const e3 = await window.tz.editEntries(ROOT + '\\\\edit.zip', [{ kind: 'rename', from: 'src/中文二.txt', to: 'src/renamed.txt' }]);
  push('edit.clash', e3.ok ? 'UNEXPECTED OK' : e3.code + ' ' + e3.message);

  return JSON.stringify(out);
})()`;

async function main() {
  if (!fs.existsSync(path.join(ROOT, 'dist-electron', 'main.js')) || !fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    console.error('缺少构建产物,请先执行 npm run build');
    process.exit(1);
  }
  makeFixture();

  const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
  const child = spawn(electron, ['dist-electron/main.js', `--remote-debugging-port=${PORT}`], { cwd: ROOT, stdio: 'ignore' });
  let ws;
  try {
    const page = await waitPort();
    const c = connect(page);
    ws = c.ws;
    await c.ready;
    await c.send('Page.enable');
    const r = await c.send('Runtime.evaluate', { expression: RUNNER(TMP), awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('渲染层执行异常: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
    const results = Object.fromEntries(JSON.parse(r.result.value));

    ok('压缩 zip', results.compress?.status === 'done', results.compress?.status);
    ok('完整性测试', String(results.test?.message || '').includes('完好'), results.test?.message);
    ok('解压 zip', results['extract.zip']?.status === 'done');
    ok('解外部 zip', results['extract.foreign']?.status === 'done');
    ok('7z 压缩/解压', results['compress.7z']?.status === 'done' && results['extract.7z']?.status === 'done');
    ok('密码 zip(正确密码)', results['extract.pw']?.status === 'done');
    ok('密码 zip(错密码被拒)', results['extract.pw.bad']?.status === 'error' && results['extract.pw.bad']?.code === 'NEED_PASSWORD', results['extract.pw.bad']?.code);
    ok('部分条目解压', results['extract.part']?.status === 'done');
    ok('编辑用副本已生成', results['edit.mk']?.status === 'done', results['edit.mk']?.status);
    ok('包内改名+删除(一次落盘)', results['edit.batch']?.status === 'done', results['edit.batch']?.status);    const after = Array.isArray(results['edit.list']) ? results['edit.list'] : [];
    ok('改名替换旧条目', after.includes('src/renamed.txt') && !after.includes('src/a.txt'), after.join(', '));
    ok('删除条目真的消失', !after.includes('src/sub/nested.md'));
    ok('中文新名写入成功', results['edit.cjk']?.status === 'done', results['edit.cjk']?.status);
    ok('撞名被前置校验拒绝', String(results['edit.clash']).startsWith('EXISTS'), results['edit.clash']);
    ok('加密包编辑:目录改写完成', results['edit.pw']?.status === 'done', results['edit.pw']?.status);
    ok('加密包编辑:无口令被拒', String(results['edit.pw.nopw']).includes('NEED_PASSWORD'), results['edit.pw.nopw']);
    ok('加密包编辑:条目已删', Array.isArray(results['edit.pw.list']) && !results['edit.pw.list'].includes('src/sub/nested.md'));
    ok('加密包编辑:内容仍加密', results['edit.pw.stillEnc']?.status === 'error' && results['edit.pw.stillEnc']?.code === 'NEED_PASSWORD', results['edit.pw.stillEnc']?.code);

    // 落盘交叉校验:逐文件哈希
    const srcMap = Object.fromEntries(walk(SRC).map((rel) => [rel, sha(path.join(SRC, rel))]));
    for (const dir of ['x-zip', 'x-7z', 'x-pw', 'x-foreign']) {
      const base = path.join(TMP, dir);
      if (!fs.existsSync(base)) { ok(`落盘 ${dir}`, false); continue; }
      const got = Object.fromEntries(walk(base)
        .map((rel) => [rel.replace(/^src[\\/]/, ''), sha(path.join(base, rel))]));
      const same = Object.keys(srcMap).every((rel) => got[rel] === srcMap[rel]);
      ok(`落盘 ${dir} 哈希一致`, same);
    }

    // 外部解压器读取:验证 zip 内中文名按 UTF-8 存储(回归防线)
    const winDir = path.join(TMP, 'x-win');
    execFileSync('powershell', ['-NoProfile', '-Command',
      `Expand-Archive -LiteralPath '${path.join(TMP, 'out.zip')}' -DestinationPath '${winDir}' -Force`], { stdio: 'ignore', env: PS_ENV });
    const winNames = walk(winDir);
    ok('资源管理器读出中文名', winNames.some((n) => n.endsWith('中文名.txt')), winNames.join(', '));

    // 编辑落盘后再次外部解压:新名可读、内容未变、被删条目不存在
    const editDir = path.join(TMP, 'x-edit');
    execFileSync('powershell', ['-NoProfile', '-Command',
      `Expand-Archive -LiteralPath '${path.join(TMP, 'edit.zip')}' -DestinationPath '${editDir}' -Force`], { stdio: 'ignore', env: PS_ENV });
    const editNames = walk(editDir);
    ok('外部读出中文新名', editNames.some((n) => n.endsWith('中文二.txt')), editNames.join(', '));
    ok('改名后内容不变', sha(path.join(editDir, 'src', 'renamed.txt')) === sha(path.join(SRC, 'a.txt')));
    ok('外部看不到已删条目', !editNames.some((n) => n.endsWith('nested.md')));

    // 错密码不得留任何文件
    const badDir = path.join(TMP, 'x-pw-bad');
    ok('错密码不落盘', !fs.existsSync(badDir) || walk(badDir).length === 0);
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    child.kill();
    await new Promise((r) => setTimeout(r, 800));
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  for (const p of PASS) console.log('  ✓ ' + p);
  for (const f of FAIL) console.log('  ✗ ' + f);
  console.log(`\n${PASS.length} passed, ${FAIL.length} failed`);
  process.exit(FAIL.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
