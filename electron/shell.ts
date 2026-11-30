/**
 * TongZip Shell 集成 — 通过 HKCU 注册表写入 Windows 资源管理器右键菜单
 *
 * 菜单项由用户在设置页自行勾选(参考 Bandizip 的自定义菜单):
 *   文件/文件夹 ▸ TongZip   压缩为 7z | ZIP | tar.gz | 压缩选项…
 *   压缩包      ▸ TongZip   打开 | 智能解压 | 解压到同名文件夹 | 解压到当前文件夹 | 解压到…
 *   关联        压缩包扩展名的 OpenWithProgids + shell\open(消除「没有关联应用」报错)
 *
 * 幂等策略: 每次安装先清空旧键再按当前选项重写,项目路径变化后可直接「重新注册」。
 */
import { execFile } from 'node:child_process';
import { app } from 'electron';
import { promisify } from 'node:util';
import path from 'node:path';
import type { AssociationStatus, ContextMenuSettings } from '../shared/types';
import { ARCHIVE_EXTS, ARCHIVE_EXTS_OPENABLE, ARCHIVE_EXTS_SYS_ONLY, ASSOC_EXTS, COMPRESS_TOKENS } from '../shared/types';

const run = promisify(execFile);
const REG = 'reg.exe';

async function reg(...args: string[]): Promise<void> {
  await run(REG, args, { windowsHide: true });
}
/** 卸载/清键时容忍「键不存在」 */
async function regQuiet(...args: string[]): Promise<void> {
  try { await reg(...args); } catch { /* 键不存在 */ }
}

const ROOT = 'HKCU\\Software\\Classes';
/** 必须与 main.ts 的 app.setAppUserModelId 一致:Windows 按此 ID 反查应用显示名/图标,
 *  不绑定时「默认应用」页/任务管理器会回落到 electron.exe 的「Electron」身份 */
const AUMID = 'com.tongzip.app';

/** 右键菜单/文件关联的目标扩展名(带点小写),来自 shared 单一数据源 */
const EXTS: string[] = ARCHIVE_EXTS.map((e) => `.${e}`);
/** 「打开方式」兜底与双击默认只覆盖自带 7za 真能打开的格式(rar/zst/iso 等不抢) */
const EXTS_OPENABLE: string[] = ARCHIVE_EXTS_OPENABLE.map((e) => `.${e}`);
const SYS_ONLY_EXTS: string[] = ARCHIVE_EXTS_SYS_ONLY.map((e) => `.${e}`);

/** 扩展名 → 展示标签(首字母大写),用于按后缀区分的类型描述(zip→Zip, 7z→7z) */
function extLabel(ext: string): string {
  const b = ext.replace(/^\./, '');
  return b.charAt(0).toUpperCase() + b.slice(1);
}
/** 每个后缀独立 ProgID,使「打开方式/文件类型」描述能按后缀区分(而非共用一个「压缩包」) */
function progidFor(ext: string): string {
  return `TongZip.${ext.replace(/^\./, '')}`;
}
/** 按后缀的类型描述文案,如「TongZip Zip文件」 */
function typeDesc(ext: string): string {
  return `TongZip ${extLabel(ext)}文件`;
}

/**
 * 启动器前缀(不含 %1,由各菜单项自行拼参数)。
 * 打包后 = 主程序;开发期 = electron.exe + 项目根目录。
 * 注意:开发期必须传目录(而非 dist-electron/main.js),否则 Electron 视为不同应用,
 * userData/单实例锁错开,右键命令会另起独立实例而非移交当前窗口。
 */
function launcher(): string {
  if (app.isPackaged) return `"${process.execPath}"`;
  return `"${process.execPath}" "${app.getAppPath()}"`;
}

/** 图标资产路径:打包后在 resources(buildResources 不自动入包,随 extraResources 携带),开发期在 build/ */
function iconAsset(name: string): string {
  return app.isPackaged ? path.join(process.resourcesPath, name) : path.join(app.getAppPath(), 'build', name);
}
/** 应用/菜单图标(打包 exe 自带 icon.ico;开发期 exe 是 electron.exe,改指 build/icon.ico) */
function appIcon(): string {
  return app.isPackaged ? `"${process.execPath}",0` : `"${iconAsset('icon.ico')}"`;
}

interface ItemDef { key: string; label: string; args: string }

/** ISS-11:菜单命令 token 必须命中 shared 协议表(COMPRESS_TOKENS),
 *  注册时硬校验,防止命令面与格式解析词表再次漂移 */
function compressItem(itemKey: string, label: string, token: string): ItemDef {
  if (!COMPRESS_TOKENS.includes(token)) {
    throw new Error(`菜单命令 token "${token}" 不在压缩格式协议表(COMPRESS_TOKENS)内,拒绝注册`);
  }
  return { key: itemKey, label, args: `--compress-as "%1" "${token}"` };
}

function compressItems(o: ContextMenuSettings): ItemDef[] {
  const all: [keyof ContextMenuSettings, ItemDef][] = [
    ['compress7z', compressItem('ACompress7z', '压缩为 7z', '.7z')],
    ['compressZip', compressItem('BCompressZip', '压缩为 ZIP', '.zip')],
    ['compressTarGz', compressItem('CCompressTarGz', '压缩为 tar.gz', '.tar.gz')],
    /* Z 前缀:让「新建压缩包…」排在子菜单最后(Explorer 按子键名排序) */
    ['compressDialog', { key: 'ZNew', label: '新建压缩包…', args: '--compress-dialog "%1"' }],
  ];
  return all.filter(([k]) => o[k]).map(([, v]) => v);
}

/** 文件夹空白处右键:%V 是当前目录 → 打开压缩对话框,名称/位置预填当前目录 */
function backgroundItems(o: ContextMenuSettings): ItemDef[] {
  if (!o.compressDialog) return [];
  return [{ key: 'ZNew', label: '新建压缩包…', args: '--compress-dialog "%V"' }];
}

function extractItems(o: ContextMenuSettings): ItemDef[] {
  const all: [keyof ContextMenuSettings, ItemDef][] = [
    ['open', { key: 'AOpen', label: '打开', args: '--open "%1"' }],
    ['smartExtract', { key: 'BSmartExtract', label: '智能解压', args: '--smart-extract "%1"' }],
    ['extractTo', { key: 'CExtractTo', label: '解压到同名文件夹', args: '--extract "%1"' }],
    ['extractHere', { key: 'DExtractHere', label: '解压到当前文件夹', args: '--extract-here "%1"' }],
    ['extractDialog', { key: 'EExtractTo', label: '解压到…', args: '--extract-to "%1"' }],
  ];
  return all.filter(([k]) => o[k]).map(([, v]) => v);
}

/**
 * 压缩菜单用 AppliesTo 在压缩包上隐藏。
 * 约束(实测):40 条 AND 组成的长表达式(1259 字符)会被 Win11 判为「永不匹配」,结果所有文件都看不到菜单,
 * 所以这里只保留最主流的 10 种压缩包后缀;列表外的格式(如 .jar/.docx 伪装成压缩包)仍会显示压缩项。
 */
const NOT_ARCHIVE_APPLIES_TO = [
  '7z', 'zip', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'iso',
].map((e) => `NOT System.FileName:~"*.${e}"`).join(' AND ');

/**
 * 分流策略:压缩菜单只挂文件/文件夹,并靠上面那份「较短」的 AppliesTo 在压缩包上隐藏;
 * 解压菜单挂在 SystemFileAssociations\<ext>(与 ProgID 无关,任何程序接管该格式都生效)。
 * AppliesTo 一旦写长(40 条)就会被判「永不匹配」导致菜单整体消失,所以列表外格式仍会显示压缩项;
 * 要彻底按类型分流只能上 COM Shell Extension。
 */

/**
 * 在 shell\TongZip 下写一组真实子菜单项(Bandizip 式二级上下文菜单)。
 * 结构铁律:每个菜单项是独立子键 shell\TongZip\shell\<ItemKey>,
 *   子键默认值/MUIVerb = 显示名,子键\command 默认值 = 命令行。
 *   (写成 command\<label> 或漏掉中间的 shell 层都是无效结构,资源管理器不会渲染任何项)
 * 父键必须写一个**空值** SubCommands(REG_SZ),与系统可展开的 hash 菜单一致;
 *   子动词全部放在 shell\<ItemKey> 下。Win11 26H1 下:
 *   - 没有 SubCommands 值 / 空值但子动词直接挂父键 → 只画箭头不展开;
 *   - 非空 SubCommands 列表也可能按错误路径解析;
 *   - 空值 SubCommands + shell\<verb> 才是可展开结构。
 * 子动词只写 MUIVerb + command(与 hash 同形);不写 ExtendedCommandLine/MultipleExtensions,
 *   这两个值在 Win11 26H1 下会让级联项被当作叶子处理。items 为空则整个不建。
 */
async function writeMenu(base: string, items: ItemDef[], cmd0: string, opts: { appliesTo?: string; label?: string } = {}): Promise<void> {
  if (!items.length) return;
  await reg('add', base, '/v', 'MUIVerb', '/d', opts.label ?? 'TongZip', '/f');
  await reg('add', base, '/v', 'Icon', '/d', appIcon(), '/f');
  await reg('add', base, '/v', 'SubCommands', '/t', 'REG_SZ', '/d', '', '/f');
  /* 父项排到菜单前面(Position=Top),否则会被系统项挤到中间 */
  await reg('add', base, '/v', 'Position', '/d', 'Top', '/f');
  if (opts.appliesTo) await reg('add', base, '/v', 'AppliesTo', '/d', opts.appliesTo, '/f');
  for (const i of items) {
    const dir = `${base}\\shell\\${i.key}`;
    await reg('add', dir, '/v', 'MUIVerb', '/d', i.label, '/f');
    /* 每个子项也挂一次图标:二级菜单里逐项显示 TongZip logo */
    await reg('add', dir, '/v', 'Icon', '/d', appIcon(), '/f');
    await reg('add', `${dir}\\command`, '/v', '', '/d', `${cmd0} ${i.args}`, '/f');
  }
}

/** 登记单个后缀的 ProgID:类型描述按后缀区分 + 图标 + 打开命令 + 绑定 AUMID */
async function writeProgid(ext: string, cmd0: string): Promise<void> {
  const p = `${ROOT}\\${progidFor(ext)}`;
  const d = typeDesc(ext);
  await reg('add', p, '/v', '', '/d', d, '/f');                    // ProgID 默认值 = 文件类型描述
  await reg('add', p, '/v', 'FriendlyTypeName', '/d', d, '/f');    // 「打开方式」条目副标题按后缀区分
  await reg('add', p, '/v', 'AppUserModelID', '/d', AUMID, '/f');  // 绑应用身份,取 TongZip 名与图标
  await reg('add', `${p}\\DefaultIcon`, '/v', '', '/d', `"${iconAsset('archive.ico')}"`, '/f');
  await reg('add', `${p}\\shell\\open\\command`, '/v', '', '/d', `${cmd0} --open "%1"`, '/f');
}

export async function installShell(o: ContextMenuSettings): Promise<void> {
  await uninstallShell(true); // 先清旧键,保证幂等与路径刷新;保留默认应用登记(刷新菜单不该抹掉它)
  const cmd0 = launcher();

  /* 文件/文件夹上的压缩菜单(压缩包由 AppliesTo 隐藏,父项统一叫 TongZip) */
  const cItems = compressItems(o);
  for (const t of ['*', 'Directory']) {
    await writeMenu(`${ROOT}\\${t}\\shell\\TongZip`, cItems, cmd0, {
      appliesTo: t === '*' ? NOT_ARCHIVE_APPLIES_TO : undefined,
    });
  }
  /* 文件夹空白处右键:新建压缩包(%V = 当前目录) */
  await writeMenu(`${ROOT}\\Directory\\Background\\shell\\TongZip`, backgroundItems(o), cmd0);

  /* 压缩包扩展名上的解压菜单。
     不能挂 `.ext\shell`:当该扩展名的类默认值指向别人的 ProgID(NanaZip/Bandizip 等)时,
     Explorer 只认 ProgID 的 shell,`.ext\shell` 里的第三方项根本不显示(实测 .7z 上完全没有)。
     SystemFileAssociations\<ext>\shell 是 Windows 专门给「某类型追加菜单」的位置,与 ProgID 无关。 */
  const eItems = extractItems(o);
  for (const e of EXTS) {
    await writeMenu(`${ROOT}\\SystemFileAssociations\\${e}\\shell\\TongZipExtract`, eItems, cmd0);
    if (o.openWith) {
      await reg('add', `${ROOT}\\${e}\\OpenWithProgids`, '/v', progidFor(e), '/t', 'REG_NONE', '/f');
    }
  }
  /* 压缩包专属图标无条件写入:文件类型图标是品牌呈现,不该被「打开方式」开关连坐;
   * 注:已被系统默认程序接管的后缀(如 .zip)由 Windows 显示接管者图标,DefaultIcon 只对
   * 无系统默认的后缀(.7z/.tar/.001 等)直接生效 */
  for (const e of EXTS_OPENABLE) {
    await reg('add', `${ROOT}\\${e}\\DefaultIcon`, '/v', '', '/d', `"${iconAsset('archive.ico')}"`, '/f');
    if (o.openWith) {
      await reg('add', `${ROOT}\\${e}\\shell\\open\\command`, '/v', '', '/d', `${cmd0} --open "%1"`, '/f');
    } else {
      await deleteOpenIfOurs(e, cmd0); // 关闭开关时清理自己写过的兜底
    }
  }

  /* 「打开方式」里显示的应用条目:按后缀独立 ProgID,描述随后缀区分(如「TongZip Zip文件」) */
  if (o.openWith) {
    for (const e of EXTS_OPENABLE) await writeProgid(e, cmd0);
    await writeAppIdentity();
  }
  await refreshIconCache(); // 菜单/文件图标变更后立即刷新 Explorer 图标缓存
}

/** 只有当 .ext\shell\open 确实指向 TongZip 时才删除,避免误伤用户设置 */
async function deleteOpenIfOurs(e: string, cmd0: string): Promise<void> {
  const key = `${ROOT}\\${e}\\shell\\open\\command`;
  try {
    const { stdout } = await run(REG, ['query', key, '/ve'], { windowsHide: true });
    // reg.exe 长值会折行,双方去掉引号/空白后再比对是否为本应用写入
    const flat = stdout.replace(/["'\s]/g, '');
    if (flat.includes(cmd0.replace(/["'\s]/g, ''))) await reg('delete', `${ROOT}\\${e}\\shell\\open`, '/f');
  } catch { /* 键不存在 */ }
}

/** keepDefaultApps=true:installShell 内部重写菜单时不清「默认应用」登记(否则勾一下开关就会从默认应用列表消失) */
export async function uninstallShell(keepDefaultApps = false): Promise<void> {
  for (const t of ['*', 'Directory', 'Directory\\Background']) {
    await regQuiet('delete', `${ROOT}\\${t}\\shell\\TongZip`, '/f');
  }
  const cmd0 = launcher();
  for (const e of EXTS) {
    await regQuiet('delete', `${ROOT}\\${e}\\shell\\TongZip`, '/f');
    await regQuiet('delete', `${ROOT}\\${e}\\shell\\TongZipExtract`, '/f');
    await regQuiet('delete', `${ROOT}\\SystemFileAssociations\\${e}\\shell\\TongZipExtract`, '/f');
    await regQuiet('delete', `${ROOT}\\${e}\\OpenWithProgids`, '/v', progidFor(e), '/f');
  }
  for (const e of EXTS_OPENABLE) {
    await deleteOpenIfOurs(e, cmd0);
  }
  /* 早期版本给 rar/zst/iso 等也写过 shell\open 兜底,同样清掉(抢 WinRAR 默认打开不合理) */
  for (const e of SYS_ONLY_EXTS) {
    await deleteOpenIfOurs(e, cmd0);
  }
  for (const e of EXTS_OPENABLE) {
    /* /f 不可省:reg.exe 删非空默认值时无 /f 会弹交互确认,管道 stdio 下永久挂起并卡死整条卸载链
     * (RC-14 实测:打包产物首次 shellInstall 卡 20+ 分钟) */
    await regQuiet('delete', `${ROOT}\\${e}\\DefaultIcon`, '/ve', '/f');
  }
  /* 删除按后缀独立 ProgID(含历史共用的单 ProgID) */
  for (const e of EXTS) {
    await regQuiet('delete', `${ROOT}\\${progidFor(e)}`, '/f');
  }
  await regQuiet('delete', `${ROOT}\\TongZip.Archive`, '/f');
  if (!keepDefaultApps) {
    await unregisterDefaultAppCapabilities(); // 真正卸载时同步撤销「默认应用」登记,避免设置里残留死条目
    await regQuiet('delete', `${ROOT}\\AppUserModelID\\${AUMID}`, '/f');
  }
  /* 清理旧版遗留 */
  await regQuiet('delete', `${ROOT}\\AppUserModelID\\TongZip;classID=TongZip`, '/f');
  for (const legacy of ['.rar', '.001']) {
    await regQuiet('delete', `${ROOT}\\${legacy}\\OpenWithProgids`, '/v', 'TongZip;classID=TongZip', '/f');
  }
}

/** 刷新资源管理器图标缓存(改 DefaultIcon 后Explorer不重启看不到新图);尽力而为,失败忽略 */
async function refreshIconCache(): Promise<void> {
  try { await run('ie4uinit.exe', ['-show']); } catch { /* 桌面环境差异,忽略 */ }
}

/**
 * 应用身份登记:在 Classes\AppUserModelID 下登记显示名与图标。
 * 缺省时「设置▸默认应用」/「打开方式」与任务栏会回落显示成宿主 exe 的「Electron」名与地球图标;
 * 补上 Icon 后,应用条目改用 TongZip 图标(打包=exe 自带 icon.ico,开发期=build/icon.ico)。
 * (各后缀 ProgID 已在 writeProgid 内绑定 AppUserModelID)
 */
async function writeAppIdentity(): Promise<void> {
  const k = `${ROOT}\\AppUserModelID\\${AUMID}`;
  await reg('add', k, '/v', '', '/d', 'TongZip', '/f');
  await reg('add', k, '/v', 'Icon', '/d', appIcon(), '/f');
}

/**
 * 把 TongZip 登记为「可被设为默认」的应用。
 * Windows 10/11 不允许第三方程序静默改写默认关联(UserChoice 受哈希保护),
 * 但只要在 HKCU\Software\RegisteredApplications + Capabilities\FileAssociations 登记,
 * 「设置 ▸ 默认应用」里就会出现 TongZip 条目,用户点一下即可把压缩包格式设为默认。
 * 同时确保 ProgID 存在(默认应用按 ProgID 解析双击行为)。
 */
export async function registerDefaultAppCapabilities(): Promise<void> {
  const cmd0 = launcher();
  /* ProgID 的创建范围必须覆盖「登记范围」:ASSOC_EXTS 里有 rar/iso/zst/wim 等
     精简引擎读不了、但完整引擎能读的格式。只登记不建 ProgID 的话,
     用户在系统「默认应用」里选中 TongZip 后双击会没有打开命令(打不开) */
  for (const e of ASSOC_EXTS) await writeProgid(`.${e}`, cmd0);
  await writeAppIdentity(); // 绑 AUMID + 图标,否则默认应用页里显示成「Electron」
  const cap = 'HKCU\\Software\\TongZip\\Capabilities';
  await reg('add', cap, '/v', 'ApplicationName', '/d', 'TongZip', '/f');
  await reg('add', cap, '/v', 'ApplicationDescription', '/d', 'TongZip 压缩包打开/解压', '/f');
  const fa = `${cap}\\FileAssociations`;
  /* 先清空再重建:历史版本登记过 docx/xlsx/jar/war 等非压缩格式,不清掉会一直
     留在「默认应用」页,让用户误以为 TongZip 能打开文档 */
  await regQuiet('delete', fa, '/f');
  /* 只把真正的压缩/归档格式登记为「可设默认」:Office 文档(docx/xlsx/odt/ods/epub)
     与开发归档(jar/war/ear)不进这个列表,避免用户误把文档双击交给压缩软件 */
  for (const e of ASSOC_EXTS) {
    /* 值名必须是带点的扩展名(.7z),否则系统「默认应用」页不认这条登记 */
    await reg('add', fa, '/v', `.${e}`, '/d', progidFor(e), '/f');
  }
  // RegisteredApplications 的值是相对本 hive 的 Capabilities 子键路径
  await reg('add', 'HKCU\\Software\\RegisteredApplications', '/v', 'TongZip', '/d', 'Software\\TongZip\\Capabilities', '/f');
}

/** 卸载时一并清理默认应用登记,避免「设置」里残留死条目 */
export async function unregisterDefaultAppCapabilities(): Promise<void> {
  await regQuiet('delete', 'HKCU\\Software\\RegisteredApplications', '/v', 'TongZip', '/f');
  await regQuiet('delete', 'HKCU\\Software\\TongZip\\Capabilities', '/f');
}

/**
 * 默认程序关联状态:逐个扩展名读 UserChoice\ProgId,看是否已经指向本应用。
 * Windows 不允许程序静默写 UserChoice(哈希保护),所以这里只做「如实展示」,
 * 让用户知道还差哪些格式,配合系统设置页的「设置默认值」一次点完。
 */
export async function associationStatus(): Promise<AssociationStatus> {
  const associated: string[] = [];
  const missing: string[] = [];
  for (const e of ASSOC_EXTS) {
    const progId = progidFor(`.${e}`);
    let ok = false;
    try {
      /* 有 UserChoice 时以它为准(哈希保护,别人写了就轮不到旧式关联) */
      const { stdout } = await run(REG, ['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.${e}\\UserChoice`, '/v', 'ProgId'], { windowsHide: true });
      ok = stdout.includes(progId);
    } catch {
      /* 没有 UserChoice:看旧式关联(设置页点芯片就是写这个) */
      try {
        const { stdout } = await run(REG, ['query', `${ROOT}\\.${e}`, '/ve'], { windowsHide: true });
        ok = stdout.includes(progId);
      } catch { ok = false; }
    }
    if (ok) {
      /* 再确认 ProgID 真的带打开命令:只有登记、没有 command 时双击打不开,
         不能给用户「已关联」的假象(一键设为默认恰好会命中这种半登记状态) */
      try {
        await run(REG, ['query', `${ROOT}\\${progId}\\shell\\open\\command`, '/ve'], { windowsHide: true });
      } catch { ok = false; }
    }
    if (ok) associated.push(e); else missing.push(e);
  }
  return { total: ASSOC_EXTS.length, exts: [...ASSOC_EXTS], associated, missing };
}

/**
 * 把单个扩展名关联到 TongZip(设置页点某个格式芯片时调用)。
 * 做法:写旧式关联(`HKCU\Software\Classes\.ext` 默认值 = 本应用 ProgID + OpenWithProgids)。
 * 若该格式已被别人的 UserChoice 锁定(哈希保护),旧式关联不会生效,此时返回 locked 由 UI 提示。
 */
export async function setAssociation(ext: string): Promise<{ locked: boolean; current?: string }> {
  const e = ext.replace(/^\./, '').toLowerCase();
  if (!ARCHIVE_EXTS_OPENABLE.includes(e) && !ARCHIVE_EXTS_SYS_ONLY.includes(e)) {
    throw new Error(`不支持的格式:${ext}`);
  }
  const cmd0 = launcher();
  const progId = progidFor(`.${e}`);
  /* 先判锁定、再决定写不写:被别的程序 UserChoice 锁住时旧式关联对双击无效,
     此时写 HKCU\Software\Classes\.ext 只会把对方的旧式默认值覆盖掉,而且取消时无法还原
     (WinRAR/Bandizip 这类安装器常写在这一层)。所以锁定时只读不写 */
  let current = '';
  try {
    const { stdout } = await run(REG, ['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.${e}\\UserChoice`, '/v', 'ProgId'], { windowsHide: true });
    current = (stdout.match(/ProgId\s+REG_SZ\s+(\S+)/) || [])[1] ?? '';
  } catch { /* 没有 UserChoice:旧式关联直接生效 */ }
  if (current && !current.toLowerCase().startsWith('tongzip')) return { locked: true, current };
  await writeProgid(`.${e}`, cmd0); // 确保 ProgID / 图标 / 打开命令存在
  await reg('add', `${ROOT}\\.${e}`, '/ve', '/d', progId, '/f');
  await reg('add', `${ROOT}\\.${e}\\OpenWithProgids`, '/v', progId, '/t', 'REG_NONE', '/f');
  return { locked: false };
}

/** 取消单个扩展名与 TongZip 的关联(设置页再次点击已关联的芯片时调用) */
export async function clearAssociation(ext: string): Promise<void> {
  const e = ext.replace(/^\./, '').toLowerCase();
  /* 与 setAssociation 同一白名单:IPC 面不接受清单外的扩展名(避免任意 ext 拼进 reg delete) */
  if (!ARCHIVE_EXTS_OPENABLE.includes(e) && !ARCHIVE_EXTS_SYS_ONLY.includes(e)) {
    throw new Error(`不支持的格式:${ext}`);
  }
  const progId = progidFor(`.${e}`);
  /* 1) UserChoice 指向本应用时整键删除,交给系统默认 */
  try {
    const { stdout } = await run(REG, ['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.${e}\\UserChoice`, '/v', 'ProgId'], { windowsHide: true });
    if (stdout.includes(progId)) await regQuiet('delete', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.${e}\\UserChoice`, '/f');
  } catch { /* 没有 UserChoice */ }
  /* 2) 旧式关联默认值 */
  try {
    const { stdout } = await run(REG, ['query', `${ROOT}\\.${e}`, '/ve'], { windowsHide: true });
    if (stdout.includes(progId)) await regQuiet('delete', `${ROOT}\\.${e}`, '/ve', '/f');
  } catch { /* 键不存在 */ }
  /* 3) 「打开方式」登记 */
  await regQuiet('delete', `${ROOT}\\.${e}\\OpenWithProgids`, '/v', progId, '/f');
}

/** 任一键位存在即视为已集成(菜单项可能全被勾掉,但 openWith 仍在) */
export async function shellStatus(): Promise<boolean> {
  const probes = [
    `${ROOT}\\*\\shell\\TongZip`,
    `${ROOT}\\SystemFileAssociations\\.7z\\shell\\TongZipExtract`,
    `${ROOT}\\${progidFor('.7z')}`,
  ];
  for (const p of probes) {
    try {
      await run(REG, ['query', p], { windowsHide: true });
      return true;
    } catch { /* 继续探测 */ }
  }
  return false;
}
