/**
 * 构建最终安装包:NSIS 内层(真实安装逻辑)+ WinForms 外壳(品牌界面)。
 *
 * 流程:
 *   1) vite build 出渲染层
 *   2) electron-builder 出 NSIS 内层包(快捷方式/目录页关闭,由外层接管)
 *   3) 把内层包移入 release/payload/ 作为载荷
 *   4) 用系统 csc.exe 编译外壳,把载荷与 logo 作为资源嵌入,输出同名 Setup
 *   5) 重算 latest.yml 的 sha512/size(自动更新校验的是外层包)
 *   6) 删除 blockmap(外壳体积结构变化,差分包无意义)
 *
 * 参数: --skip-build 跳过 vite build;--skip-inner 复用已有 release/payload
 */
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const R = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(R, 'package.json'), 'utf8'));
const VER = pkg.version;
const RELEASE = path.join(R, 'release');
const PAYLOAD_DIR = path.join(RELEASE, 'payload');
const SETUP_NAME = `TongZip Setup ${VER}.exe`;
const INNER = path.join(RELEASE, SETUP_NAME);
const PAYLOAD = path.join(PAYLOAD_DIR, SETUP_NAME);
const OUTER = path.join(RELEASE, SETUP_NAME);
const CSC = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const INSTALLER_SRC = path.join(R, 'build', 'installer-ui', 'Installer.cs');
const ICON = path.join(R, 'build', 'icon.ico');
const LOGO = path.join(R, 'build', 'icon.png');

const skipBuild = process.argv.includes('--skip-build');
const skipInner = process.argv.includes('--skip-inner');

function run(label, cmd, args, opts) {
  console.log(`\n=== ${label} ===`);
  const r = spawnSync(cmd, args, Object.assign({ stdio: 'inherit', cwd: R, shell: false }, opts || {}));
  if (r.status !== 0) {
    console.error(`FAILED: ${label} (exit=${r.status})`);
    process.exit(r.status || 1);
  }
}

function sha512Base64(file) {
  const h = crypto.createHash('sha512');
  h.update(fs.readFileSync(file));
  return h.digest('base64');
}

// 1) 渲染层
if (!skipBuild) run('vite build', process.execPath, [path.join(R, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']);

// 2) NSIS 内层
if (!skipInner) {
  run('electron-builder (inner nsis)', process.execPath, [
    path.join(R, 'node_modules', 'electron-builder', 'cli.js'),
    '--win', '--publish', 'never',
  ]);
  if (!fs.existsSync(INNER)) throw new Error(`内层安装包未生成:${INNER}`);
  fs.mkdirSync(PAYLOAD_DIR, { recursive: true });
  fs.copyFileSync(INNER, PAYLOAD);
  console.log(`inner payload -> ${PAYLOAD} (${fs.statSync(PAYLOAD).size} bytes)`);
} else {
  if (!fs.existsSync(PAYLOAD)) throw new Error(`--skip-inner 但载荷不存在:${PAYLOAD}`);
  console.log(`reuse payload: ${PAYLOAD}`);
  // electron-builder 本次未跑,win-unpacked 必须已存在(崩溃演练/产物核查依赖)
  if (!fs.existsSync(path.join(RELEASE, 'win-unpacked', 'TongZip.exe'))) {
    throw new Error('--skip-inner 需要 release/win-unpacked 已在位');
  }
}

// 3) 编译外壳并覆盖同名 Setup
if (!fs.existsSync(CSC)) throw new Error(`未找到 csc.exe:${CSC}(需要 .NET Framework 4.x)`);
run('csc (installer shell)', CSC, [
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+',
  `/out:${OUTER}`,
  `/win32icon:${ICON}`,
  `/resource:${PAYLOAD},tongzip-setup-payload.exe`,
  `/resource:${LOGO},logo.png`,
  '/r:System.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll',
  INSTALLER_SRC,
]);
if (!fs.existsSync(OUTER)) throw new Error('外壳编译产物缺失');
console.log(`\nshell -> ${OUTER} (${fs.statSync(OUTER).size} bytes)`);

// 4) latest.yml 以「外壳包」为准重算(自动更新下载并校验的是这个文件)
const size = fs.statSync(OUTER).size;
const b64 = sha512Base64(OUTER);
const url = SETUP_NAME.replace(/ /g, '%20');
const yml = [
  `version: ${VER}`,
  'files:',
  `  - url: ${url}`,
  `    sha512: ${b64}`,
  `    size: ${size}`,
  `path: ${SETUP_NAME}`,
  `sha512: ${b64}`,
  `releaseDate: '${new Date().toISOString()}'`,
  '',
].join('\n');
fs.writeFileSync(path.join(RELEASE, 'latest.yml'), yml, 'utf8');
console.log('latest.yml rewritten for shell package');

/* 4b) CNB 更新通道指针:同一份校验信息,但文件 URL 用 CNB Release 的绝对地址。
 * 仓库内 updates/latest.yml 是双源更新的稳定入口(无需预先知道 tag),
 * 发布新版本时把它一起提交,CNB 源就能发现版本并从附件下载。 */
const CNB_TAG = `v${VER}`;
const CNB_ASSET = `${SETUP_NAME.replace(/ /g, '%20')}`;
const CNB_ASSET_URL = `https://cnb.cool/NTZ-333/TongZip/-/releases/download/${CNB_TAG}/${CNB_ASSET}`;
const cnbYml = [
  `version: ${VER}`,
  'files:',
  `  - url: ${CNB_ASSET_URL}`,
  `    sha512: ${b64}`,
  `    size: ${size}`,
  `path: ${CNB_ASSET_URL}`,
  `sha512: ${b64}`,
  `releaseDate: '${new Date().toISOString()}'`,
  '',
].join('\n');
fs.mkdirSync(path.join(R, 'updates'), { recursive: true });
fs.writeFileSync(path.join(R, 'updates', 'latest.yml'), cnbYml, 'utf8');
console.log(`CNB channel pointer -> updates/latest.yml (${CNB_ASSET_URL})`);

// 5) 外壳结构下差分包无意义,删掉避免 updater 误用
const blockmap = path.join(RELEASE, `${SETUP_NAME}.blockmap`);
if (fs.existsSync(blockmap)) { fs.rmSync(blockmap); console.log('removed blockmap (differential disabled)'); }

console.log('\n=== 安装包构建完成 ===');
console.log(`  ${OUTER}`);
console.log(`  sha512 ${b64.slice(0, 24)}…  ${size} bytes`);
