/**
 * 创建压缩包面板 — 现代简洁:
 * 文件区(可拖入/增删) · 名称/位置 · 格式 · 等级 · 密码 · 分卷
 * 字典/固实/多线程/加密文件头等参数收进「高级设置」,默认折叠。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArchiveFormat, CompressJob } from '@shared/types';
import { isCreatableFormat, ZIP_PW_OK } from '@shared/types';
import { Modal, useToast, useModalCloseBridge, ModalCloseBinder } from './ui';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from './ui/select';
import { IconArchive, IconAdd, IconChevronDown, IconClose, IconFolder, IconWarn, IconEye, IconEyeOff } from './icons';
import { FORMAT_EXT, SAVE_FILTERS, basename, parentDir, fmtBytes } from '../lib/format';
import { cn } from '@/lib/utils';
import type { AppApi } from '../App';

const FORMATS: { v: ArchiveFormat; label: string; hint: string }[] = [
  { v: '7z', label: '7Z', hint: '压缩率最高,推荐' },
  { v: 'zip', label: 'ZIP', hint: '兼容性最好' },
  { v: 'tar.gz', label: 'TAR.GZ', hint: 'Linux / macOS 通用' },
  { v: 'tar.bz2', label: 'TAR.BZ2', hint: '更高压缩率的 tar' },
  { v: 'tar.xz', label: 'TAR.XZ', hint: '最高压缩率的 tar' },
  { v: 'tar', label: 'TAR', hint: '仅打包不压缩' },
];

const LEVELS: { v: number; label: string }[] = [
  { v: 0, label: '仅存储' },
  { v: 1, label: '最快' },
  { v: 3, label: '快速' },
  { v: 5, label: '标准' },
  { v: 7, label: '较高' },
  { v: 9, label: '最高' },
];

/**
 * 压缩预设:一次把格式/等级/字典/固实/多线程配齐,新手点一下就能压。
 * 手改任一参数即取消选中态——否则显示「最小体积」实际却是自定义,是骗人。
 */
const PRESETS: { key: string; label: string; hint: string; apply: { format: ArchiveFormat; level: number; dict: string; solid: string; mt: boolean } }[] = [
  { key: 'daily', label: '日常使用', hint: '7Z · 标准 · 速度与体积平衡', apply: { format: '7z', level: 5, dict: '16m', solid: 'auto', mt: true } },
  { key: 'min', label: '最小体积', hint: '7Z · 最高 · 大字典固实,最慢但最小', apply: { format: '7z', level: 9, dict: '64m', solid: 'on', mt: true } },
  { key: 'fast', label: '快速压缩', hint: '7Z · 最快 · 先拿到结果再说', apply: { format: '7z', level: 1, dict: '4m', solid: 'auto', mt: true } },
  { key: 'compat', label: '兼容性优先', hint: 'ZIP · 标准 · 任何系统都能解', apply: { format: 'zip', level: 5, dict: '16m', solid: 'auto', mt: true } },
];

const DICTS = ['1m', '4m', '16m', '32m', '64m'];
const SOLIDS = ['auto', 'on', 'off', '1g', '64m', '32m'];

/** 本身已是高压缩格式的后缀:再压几乎不会变小,只会多出档案头开销 */
const PRECOMPRESSED = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'avif', 'tiff',
  'mp3', 'aac', 'ogg', 'opus', 'flac', 'm4a',
  'mp4', 'mov', 'mkv', 'webm', 'wmv', 'm4v',
  'zip', '7z', 'rar', 'gz', 'bz2', 'xz', 'zst', 'tgz', 'txz',
  'apk', 'jar', 'epub', 'iso', 'cab', 'wim', 'pdf', 'woff', 'woff2',
]);

export default function CompressDialog({ sources, api, presetFormat, appendTo, onClose }: {
  sources: string[];
  api: AppApi;
  presetFormat?: ArchiveFormat;
  /** 现有压缩包路径:将源文件追加进去,输出锁定 */
  appendTo?: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [close, bindClose] = useModalCloseBridge(onClose);
  const appendFormat: ArchiveFormat | null = appendTo
    ? (/\.zip$/i.test(appendTo) ? 'zip' : /\.7z$/i.test(appendTo) ? '7z' : null)
    : null;
  const [items, setItems] = useState<string[]>(sources);
  /* ISS-02:预设格式(如 shell 传入 tar.zst)不在引擎能力表内时回退 7Z 并明示原因,不静默 */
  const [fmtNote] = useState<string | null>(() => (
    presetFormat && !appendFormat && !isCreatableFormat(presetFormat)
      ? `当前内置引擎不支持创建 ${presetFormat.toUpperCase()} 格式，已自动回退为 7Z。` : null
  ));
  const [format, setFormat] = useState<ArchiveFormat>(() => {
    const f = appendFormat ?? presetFormat ?? '7z';
    return isCreatableFormat(f) ? f : '7z';
  });
  const [level, setLevel] = useState(5);
  const [password, setPassword] = useState('');
  const [encOn, setEncOn] = useState(false);
  const [volOn, setVolOn] = useState(false);
  const [volume, setVolume] = useState('700m');
  const [output, setOutput] = useState('');
  const [touchedOut, setTouchedOut] = useState(false);
  const [adv, setAdv] = useState(false);
  /* 高级 */
  const [dict, setDict] = useState('16m');
  const [solid, setSolid] = useState('auto');
  const [mt, setMt] = useState(true);
  const [encHeaders, setEncHeaders] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dropIn, setDropIn] = useState(false);
  /* 当前选中的压缩预设;任一参数被手改即置 null */
  const [preset, setPreset] = useState<string | null>(null);
  const [pwVisible, setPwVisible] = useState(false);
  /* 待压缩总量(可实测);压缩后大小取决于内容,不编造百分比 */
  const [srcBytes, setSrcBytes] = useState<number | null>(null);

  const is7z = format === '7z';
  const canEnc = is7z || format === 'zip';
  const canVol = is7z || format === 'zip';

  /* 未指定预设时,格式/等级跟随用户默认设置 */
  const inited = useRef(false);
  const baseLevel = useRef(5);
  useEffect(() => {
    void window.tz.getSettings().then((s) => {
      if (inited.current) return;
      inited.current = true;
      if (!appendFormat && !presetFormat && s.defaultFormat) setFormat(s.defaultFormat);
      if (!appendTo && typeof s.defaultLevel === 'number') {
        baseLevel.current = s.defaultLevel;
        setLevel(s.defaultLevel);
      }
    });
  }, [appendFormat, presetFormat, appendTo]);

  /* 智能提示:所选全部为已压缩格式时自动切「仅存储」,避免白耗时间还变大 */
  const allPre = useMemo(() => items.length > 0 && items.every((p) => {
    const dot = p.lastIndexOf('.');
    return dot > 0 && PRECOMPRESSED.has(p.slice(dot + 1).toLowerCase());
  }), [items]);
  const levelTouched = useRef(false);
  const autoStore = useRef(false);
  useEffect(() => {
    if (appendTo || levelTouched.current) return;
    /* 自动转「仅存储」会改掉预设隐含的等级,选中态必须同步清掉,不能挂着「最小体积」显示存储 */
    if (allPre && level !== 0) { setLevel(0); autoStore.current = true; setPreset(null); }
    else if (!allPre && autoStore.current) { setLevel(baseLevel.current); autoStore.current = false; }
  }, [allPre, level, appendTo]);

  /* 输出路径跟随首个源文件与格式自动推导(用户手动改过则尊重) */
  useEffect(() => {
    if (appendTo) { setOutput(appendTo); return; }
    if (touchedOut || !items.length) return;
    void window.tz.defaultOutput(items).then((p) => {
      if (!p) return;
      setOutput(p.replace(/\.(7z|zip|tar(\.(gz|bz2|xz|zst))?|tgz|txz)$/i, FORMAT_EXT[format]));
    });
  }, [items, format, touchedOut, appendTo]);

  const addFiles = async () => {
    const r = await window.tz.pickFiles();
    if (r.ok && r.data.length) setItems((prev) => [...new Set([...prev, ...r.data])]);
  };
  const addFolder = async () => {
    const r = await window.tz.pickFolder();
    const dir = r.ok ? r.data : null;
    if (dir) setItems((prev) => (prev.includes(dir) ? prev : [...prev, dir]));
  };

  const volumeOk = useMemo(() => !volOn || /^\d+(\.\d+)?[kmg]?$/i.test(volume), [volOn, volume]);

  /** 套用预设:格式/等级/字典/固实/多线程一起改 */
  const applyPreset = (p: typeof PRESETS[number]) => {
    setPreset(p.key);
    setFormat(p.apply.format);
    setLevel(p.apply.level);
    setDict(p.apply.dict);
    setSolid(p.apply.solid);
    setMt(p.apply.mt);
  };

  /* 待压总量实测:只在源项变化时取,失败就不显示估算行(不拿 0 骗用户) */
  useEffect(() => {
    if (!items.length) { setSrcBytes(null); return; }
    let alive = true;
    void window.tz.totalSize(items).then((r) => { if (alive && r.ok) setSrcBytes(r.data); });
    return () => { alive = false; };
  }, [items]);

  const start = async () => {
    if (!items.length) { toast('请先添加要压缩的文件或文件夹。', 'err'); return; }
    if (!output) { toast('请填写压缩包名称与保存位置。', 'err'); return; }
    if (!volumeOk) { toast('分卷大小格式应为 数字+单位,如 700m。', 'err'); return; }
    /* ISS-02 提交前预检:与主进程 preflightCompress 同源判据(ZIP_PW_OK/能力表),UI 先把原因说清楚 */
    if (!isCreatableFormat(format)) { toast(`当前内置引擎不支持创建 ${format.toUpperCase()} 格式，请改用 7Z/ZIP/TAR 族。`, 'err'); return; }
    if (canEnc && encOn && password && format === 'zip' && !ZIP_PW_OK.test(password)) {
      toast('ZIP 密码仅支持 ASCII 可打印字符(中文会导致引擎失败)。请改用 ASCII 密码，或切换为 7Z 格式。', 'err');
      return;
    }
    setBusy(true);
    const usePw = canEnc && (encOn || password);
    const job: CompressJob = {
      sources: items, output, format, level,
      dict: is7z ? dict : '16m',
      solid: is7z ? solid : 'auto',
      multiThread: mt,
      password: usePw ? password : undefined,
      encryptHeaders: is7z ? encHeaders : false,
      volume: canVol && volOn && volume ? volume : undefined,
    };
    const r = await window.tz.compress(job);
    if (!r.ok) { setBusy(false); toast(r.message, 'err'); return; }
    // 压缩启动即弹独立任务窗口；创建对话框立即收起，进度/错误统一在任务窗口呈现
    void window.tz.taskWindowOpen();
    void window.tz.taskPathSet(r.data.taskId, { output });
    api.trackTask(r.data.taskId, 'compress', (j) => {
      setBusy(false);
      if (j.status === 'done') {
        toast(appendTo ? `已添加到 ${basename(output)}` : `已生成 ${basename(output)}`);
        if (appendTo) api.refreshArchive();
      } else if (j.status === 'error') {
        toast(j.message ?? '压缩失败', 'err');
      }
    }, { label: basename(output), path: output });
    close();
  };

  return (
    <Modal title={appendTo ? '添加到压缩包' : '压缩文件'} icon={<IconArchive />} onClose={onClose} width={620}>
      <ModalCloseBinder bind={bindClose} />
      <div className="stack">
        {/* 摘要行:选了多少、多大,一眼确认没选错东西 */}
        {!appendTo && items.length > 0 && (
          <div className="cz-summary">
            已选择 <b>{items.length}</b> 项{srcBytes != null && <> · 合计 <b>{fmtBytes(srcBytes)}</b></>}
          </div>
        )}

        {/* 拖拽区(参考图):常显虚线框 + 选择文件主按钮;已选文件以 chips 呈现 */}
        {!appendTo && (
          <div
            className={`drop-zone ${dropIn ? 'drag' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDropIn(true); }}
            onDragLeave={() => setDropIn(false)}
            onDrop={(e) => {
              e.preventDefault(); setDropIn(false);
              const p = Array.from(e.dataTransfer.files).map((f) => window.tz.pathForFile(f));
              if (p.length) setItems((prev) => [...new Set([...prev, ...p])]);
            }}
          >
            <IconFolder className="dz-folder" />
            <div className="dz-main">把文件或文件夹拖到这里</div>
            <div className="dz-hint">支持任意多个文件与文件夹混合</div>
            <div className="dz-btns">
              <button type="button" className="tbtn primary sm" onClick={() => void addFiles()}>选择文件</button>
              <button type="button" className="tbtn bordered sm" onClick={() => void addFolder()}>选择文件夹</button>
            </div>
          </div>
        )}
        {items.length > 0 && (
          <div className="chips">
            {items.map((s) => (
              <span className="chip" key={s} title={s}>
                <span>{basename(s)}</span>
                {!appendTo && (
                  <button onClick={() => setItems((prev) => prev.filter((x) => x !== s))}><IconClose /></button>
                )}
              </span>
            ))}
            {!appendTo && (
              <>
                <button className="tbtn sm" onClick={() => void addFiles()}><IconAdd /> 继续添加</button>
                <button className="tbtn sm" onClick={() => void addFolder()}><IconFolder /> 添加文件夹</button>
              </>
            )}
          </div>
        )}

        {/* 名称 + 格式 */}
        {!appendTo && (
          <div className="grid2">
            <div className="field">
              <label htmlFor="cz-name">压缩包名称</label>
              <input id="cz-name" className="input" value={basename(output)} placeholder="name.7z"
                onChange={(e) => {
                  const dir = output ? parentDir(output) : '';
                  setOutput(`${dir}\\${e.target.value}`);
                  setTouchedOut(true);
                }} />
            </div>
            <div className="field">
              <label>格式</label>
              <Select value={format} onValueChange={(v) => { setFormat(v as ArchiveFormat); setPreset(null); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{FORMATS.map((f) => <SelectItem key={f.v} value={f.v}>{f.label} — {f.hint}</SelectItem>)}</SelectContent>
              </Select>
              {fmtNote && <div className="note pre-note"><IconWarn /><span>{fmtNote}</span></div>}
            </div>
          </div>
        )}
        {appendTo && (
          <div className="note">目标压缩包:{basename(appendTo)}(格式固定为 {appendFormat?.toUpperCase() ?? '未知'})</div>
        )}

        {/* 保存位置 + 压缩等级 */}
        {!appendTo && (
          <div className="grid2">
            <div className="field">
              <label>保存位置</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" readOnly value={output ? parentDir(output) : ''} placeholder="选择文件夹…"
                  onClick={async () => {
                    const r = await window.tz.pickFolder();
                    if (r.ok && r.data) {
                      const name = basename(output) || `新建压缩包${FORMAT_EXT[format]}`;
                      setOutput(`${r.data}\\${name}`); setTouchedOut(true);
                    }
                  }} />
                <button type="button" className="tbtn bordered" onClick={async () => {
                  const r = await window.tz.saveAs(output || `新建压缩包${FORMAT_EXT[format]}`, SAVE_FILTERS);
                  if (r.ok && r.data) { setOutput(r.data); setTouchedOut(true); }
                }}>浏览</button>
              </div>
            </div>
            <div className="field">
              <label>压缩等级</label>
              <Select value={String(level)} disabled={format === 'tar'}
                onValueChange={(v) => { levelTouched.current = true; setLevel(Number(v)); setPreset(null); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{LEVELS.map((l) => <SelectItem key={l.v} value={String(l.v)}>{l.label}</SelectItem>)}</SelectContent>
              </Select>
              {allPre && (
                <div className="note pre-note">
                  <IconWarn />
                  <span>所选文件本身已是压缩格式(PNG/ZIP/MP4 等),再压几乎不会变小,反而会多出档案头开销。
                    {level === 0 ? '已自动切换为「仅存储」,直接打包不浪费 CPU。' : '建议切换为「仅存储」。'}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 压缩预设:一点配齐格式/等级/字典/固实/多线程;手改任一参数就取消选中态 */}
        {!appendTo && (
          <div className="field">
            <label>压缩预设</label>
            <div className="preset-row">
              {PRESETS.map((p) => (
                <button key={p.key} type="button" title={p.hint}
                  className={cn('preset', preset === p.key && 'on')}
                  onClick={() => applyPreset(p)}>
                  <b>{p.label}</b>
                  <small>{p.hint}</small>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 密码 */}
        {canEnc && (
          <div className="field">
            <label className="checkline">
              <input type="checkbox" checked={encOn} onChange={(e) => setEncOn(e.target.checked)} />
              添加密码
            </label>
            {encOn && (
              <>
                <div className="pw-wrap">
                  <input className="input" type={pwVisible ? 'text' : 'password'} autoFocus placeholder="输入密码" value={password}
                    onChange={(e) => setPassword(e.target.value)} />
                  {/* 显示/隐藏切换:密码输错看不见比输错更难发现 */}
                  <button type="button" className="pw-eye" title={pwVisible ? '隐藏密码' : '显示密码'}
                    aria-label="切换密码可见性" onClick={() => setPwVisible(!pwVisible)}>
                    {pwVisible ? <IconEyeOff /> : <IconEye />}
                  </button>
                </div>
                {/* ISS-02:ZIP 口令字符集行内提示,输入时即时变色,不等提交/引擎报错 */}
                {format === 'zip' && (
                  <div className={cn('note', password && !ZIP_PW_OK.test(password) && 'pre-note')}>
                    {password && !ZIP_PW_OK.test(password)
                      ? <><IconWarn /><span>检测到非 ASCII 字符:ZIP 传统加密仅支持 ASCII 可打印字符密码，请修改或改用 7Z 格式。</span></>
                      : <span>ZIP 密码仅支持 ASCII 可打印字符;需要中文密码请改用 7Z。</span>}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 高级设置(默认折叠) */}
        <div className={`adv ${adv ? 'open' : ''}`}>
          <button type="button" className="adv-toggle" onClick={() => setAdv(!adv)}>
            <IconChevronDown className="chev" style={{ width: 14, height: 14 }} />
            高级设置
            <span className="note" style={{ marginLeft: 'auto', fontWeight: 400 }}>字典 · 固实 · 多线程 · 文件头加密</span>
          </button>
          {adv && (
            <div className="adv-body">
              {/* 不支持的选项给原因,不能只置灰让用户猜(规范要求) */}
              {!is7z && (
                <div className="note">字典大小、固实归档、多线程与加密文件头是 7Z 专有参数，当前 {format.toUpperCase()} 不支持，这些项已置灰。需要它们请改选 7Z。</div>
              )}
              {canVol && !appendTo && (
                <div className="field">
                  <label className="checkline">
                    <input type="checkbox" checked={volOn} onChange={(e) => setVolOn(e.target.checked)} />
                    分卷压缩(7Z / ZIP)
                  </label>
                  {volOn && (
                    <input className={`input ${!volumeOk && volume ? 'err' : ''}`} placeholder="每卷大小,如 700m / 4g"
                      value={volume} onChange={(e) => setVolume(e.target.value.trim())} />
                  )}
                </div>
              )}
              <div className="grid2">
                <div className="field">
                  <label>字典大小(仅 7Z)</label>
                  <Select value={dict} disabled={!is7z} onValueChange={(v) => { setDict(v); setPreset(null); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{DICTS.map((d) => <SelectItem key={d} value={d}>{d.toUpperCase()}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="field">
                  <label>固实归档(仅 7Z)</label>
                  <Select value={solid} disabled={!is7z} onValueChange={(v) => { setSolid(v); setPreset(null); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{SOLIDS.map((s) => <SelectItem key={s} value={s}>{s === 'auto' ? '自动' : s === 'on' ? '开启' : s === 'off' ? '关闭' : s.toUpperCase()}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div className="rowline">
                <div>
                  <div className="rl-label">多线程加速(仅 7Z)</div>
                  <div className="rl-sub">利用全部 CPU 核心</div>
                </div>
                <button type="button" className={`switch ${mt ? 'on' : ''}`} disabled={!is7z} onClick={() => { setMt(!mt); setPreset(null); }} />
              </div>
              {is7z && (
                <div className="rowline">
                  <div>
                    <div className="rl-label">加密文件头</div>
                    <div className="rl-sub">需密码才能看到文件名(配合密码使用)</div>
                  </div>
                  <button type="button" className={`switch ${encHeaders ? 'on' : ''}`} disabled={!encOn} onClick={() => setEncHeaders(!encHeaders)} />
                </div>
              )}
            </div>
          )}
        </div>

        {/* 预计输出:待压量实测,结果量只给定性区间——压缩率取决于内容,编造百分比就是骗人 */}
        {!appendTo && srcBytes != null && (
          <div className="note">
            {format === 'tar' || level === 0
              ? `预计输出约 ${fmtBytes(srcBytes)}（${format === 'tar' ? 'TAR 仅打包' : '仅存储'}，不压缩）`
              : `${fmtBytes(srcBytes)} 待压缩 · 实际输出取决于内容：文本/代码常能压到 20–40%，图片视频与已压缩文件几乎不变`}
          </div>
        )}

        <div className="foot">
          <button type="button" className="tbtn" onClick={close} disabled={busy}>取消</button>
          <button type="button" className="tbtn primary" onClick={() => void start()} disabled={busy || !items.length || !output}>
            {busy ? '进行中…' : appendTo ? '添加到压缩包' : '创建压缩包'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
