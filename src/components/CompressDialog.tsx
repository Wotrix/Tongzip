/**
 * 新建/追加压缩包对话框 — 零表单辅助标签(.label)、零滚动条一屏布局:
 * [文件名 + 格式切换器 + 保存目录] 一体化组块 · [源文件芯片池 + 右侧添加图标] · [四档压缩强度轨] · [同行密码(含存密码本钥匙)与分卷]
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArchiveFormat, CompatWarning, CompressJob } from '@shared/types';
import { isCreatableFormat, ZIP_PW_OK } from '@shared/types';
import { ContextMenu, Modal, useToast, useModalCloseBridge, ModalCloseBinder } from './ui';
import {
  IconArchive, IconAdd, IconChevronDown, IconClose, IconFolder, IconOpen,
  IconWarn, IconEye, IconEyeOff, IconLock, IconKey, IconCut, IconGlobe, IconShield,
} from './icons';
import FileGlyph from './FileGlyph';
import { FORMAT_EXT, SAVE_FILTERS, basename, parentDir, fmtBytes } from '../lib/format';
import { cn } from '@/lib/utils';
import type { AppApi } from '../App';

const PRIMARY_FMTS: ArchiveFormat[] = ['7z', 'zip', 'tar.gz'];
const EXTRA_FMTS: { v: ArchiveFormat; label: string }[] = [
  { v: 'tar.xz', label: '.tar.xz' },
  { v: 'tar.bz2', label: '.tar.bz2' },
  { v: 'tar', label: '.tar' },
];

const PRECOMPRESSED = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'avif', 'tiff',
  'mp3', 'aac', 'ogg', 'opus', 'flac', 'm4a',
  'mp4', 'mov', 'mkv', 'webm', 'wmv', 'm4v',
  'zip', '7z', 'rar', 'gz', 'bz2', 'xz', 'zst', 'tgz', 'txz',
  'apk', 'jar', 'epub', 'iso', 'cab', 'wim', 'pdf', 'woff', 'woff2',
]);

function stripKnownArchiveExt(name: string): string {
  return name.replace(/\.(tar\.(gz|bz2|xz|zst)|7z|zip|tar|tgz|tbz2?|txz)$/i, '');
}

const JUNK_EXCLUDES = ['.DS_Store', '__MACOSX', 'Thumbs.db', 'desktop.ini', '._*', '.Spotlight-V100'];

type PurposeKey = NonNullable<CompressJob['purpose']>;

export default function CompressDialog({ sources, api, presetFormat, appendTo, onClose }: {
  sources: string[];
  api: AppApi;
  presetFormat?: ArchiveFormat;
  appendTo?: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [close, bindClose] = useModalCloseBridge(onClose);
  const appendFormat: ArchiveFormat | null = appendTo
    ? (/\.zip$/i.test(appendTo) ? 'zip' : /\.7z$/i.test(appendTo) ? '7z' : null)
    : null;

  const [items, setItems] = useState<string[]>(sources);
  const [fmtNote] = useState<string | null>(() => (
    presetFormat && !appendFormat && !isCreatableFormat(presetFormat)
      ? `不支持创建 ${presetFormat.toUpperCase()}，已回退为 .7z` : null
  ));
  const [format, setFormat] = useState<ArchiveFormat>(() => {
    const f = appendFormat ?? presetFormat ?? '7z';
    return isCreatableFormat(f) ? f : '7z';
  });
  const [level, setLevel] = useState(5);
  const [password, setPassword] = useState('');
  const [pwVisible, setPwVisible] = useState(false);
  const [saveBookAndHeader, setSaveBookAndHeader] = useState(true);
  const [volume, setVolume] = useState('');
  const [output, setOutput] = useState('');
  const [touchedOut, setTouchedOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dropIn, setDropIn] = useState(false);
  const [srcBytes, setSrcBytes] = useState<number | null>(null);
  const [purpose, setPurpose] = useState<PurposeKey>('general');
  const [stripJunk, setStripJunk] = useState(true);
  const [compatWarns, setCompatWarns] = useState<CompatWarning[]>([]);
  const [moreFmtMenu, setMoreFmtMenu] = useState<{ x: number; y: number } | null>(null);

  const is7z = format === '7z';
  const canEnc = is7z || format === 'zip';
  const canVol = is7z || format === 'zip';

  const inited = useRef(false);
  const baseLevel = useRef(5);
  useEffect(() => {
    void window.tz.getSettings().then((s) => {
      if (inited.current) return;
      inited.current = true;
      if (!appendFormat && !presetFormat && s.defaultFormat && isCreatableFormat(s.defaultFormat)) {
        setFormat(s.defaultFormat);
      }
      if (!appendTo && typeof s.defaultLevel === 'number') {
        baseLevel.current = s.defaultLevel;
        setLevel(s.defaultLevel);
      }
    });
  }, [appendFormat, presetFormat, appendTo]);

  const allPre = useMemo(() => items.length > 0 && items.every((p) => {
    const dot = p.lastIndexOf('.');
    return dot > 0 && PRECOMPRESSED.has(p.slice(dot + 1).toLowerCase());
  }), [items]);

  const levelTouched = useRef(false);
  const autoStore = useRef(false);
  useEffect(() => {
    if (appendTo || levelTouched.current) return;
    if (allPre && level !== 0) { setLevel(0); autoStore.current = true; }
    else if (!allPre && autoStore.current) { setLevel(baseLevel.current); autoStore.current = false; }
  }, [allPre, level, appendTo]);

  useEffect(() => {
    if (appendTo) { setOutput(appendTo); return; }
    if (!items.length) return;
    if (touchedOut && output) {
      const dir = parentDir(output);
      const stem = stripKnownArchiveExt(basename(output)) || '新建压缩包';
      setOutput(`${dir}\\${stem}${FORMAT_EXT[format]}`);
      return;
    }
    void window.tz.defaultOutput(items).then((p) => {
      if (!p) return;
      setOutput(p.replace(/\.(7z|zip|tar(\.(gz|bz2|xz|zst))?|tgz|txz)$/i, FORMAT_EXT[format]));
    });
  }, [items, format]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!items.length) { setSrcBytes(null); setCompatWarns([]); return; }
    let alive = true;
    void window.tz.totalSize(items).then((r) => { if (alive && r.ok) setSrcBytes(r.data); });
    if (!appendTo) {
      void window.tz.checkCompat?.(items, purpose).then((r) => {
        if (alive && r?.ok) setCompatWarns(r.data);
      });
    }
    return () => { alive = false; };
  }, [items, purpose, appendTo]);

  const selectPurpose = (next: PurposeKey) => {
    setPurpose(next);
    if (appendTo) return;
    if (next === 'windows') { setFormat('zip'); setStripJunk(true); }
    else if (next === 'linux') { setFormat('tar.gz'); setStripJunk(true); }
    else if (next === 'macos') { setFormat('zip'); }
    else { setFormat('7z'); }
  };

  const addFiles = async () => {
    const r = await window.tz.pickFiles();
    if (r.ok && r.data.length) setItems((prev) => [...new Set([...prev, ...r.data])]);
  };
  const addFolder = async () => {
    const r = await window.tz.pickFolder();
    if (r.ok && r.data) setItems((prev) => (prev.includes(r.data!) ? prev : [...prev, r.data!]));
  };

  const volTrim = volume.trim();
  const volumeOk = !volTrim || /^\d+(\.\d+)?[kmg]?$/i.test(volTrim);

  const stemVal = useMemo(() => stripKnownArchiveExt(basename(output)), [output]);
  const destDir = useMemo(() => (output ? parentDir(output) : ''), [output]);

  const changeStem = (raw: string) => {
    const clean = stripKnownArchiveExt(raw);
    const dir = destDir || (items[0] ? parentDir(items[0]) : 'C:');
    setOutput(`${dir}\\${clean}${FORMAT_EXT[format]}`);
    setTouchedOut(true);
  };

  const pickDestDir = async () => {
    const r = await window.tz.pickFolder();
    if (r.ok && r.data) {
      const sName = stemVal || '新建压缩包';
      setOutput(`${r.data}\\${sName}${FORMAT_EXT[format]}`);
      setTouchedOut(true);
    }
  };

  const pickSaveAs = async () => {
    const r = await window.tz.saveAs(output || `新建压缩包${FORMAT_EXT[format]}`, SAVE_FILTERS);
    if (r.ok && r.data) {
      setOutput(r.data);
      setTouchedOut(true);
    }
  };

  const start = async () => {
    if (!items.length) { toast('请先添加要压缩的文件或文件夹', 'err'); return; }
    if (!output || !stemVal.trim()) { toast('请填写压缩包名称', 'err'); return; }
    if (!volumeOk) { toast('分卷大小格式如 700m / 4g', 'err'); return; }
    if (!isCreatableFormat(format)) { toast(`不支持创建 ${format.toUpperCase()} 格式`, 'err'); return; }
    const pw = canEnc && password ? password : '';
    if (pw && format === 'zip' && !ZIP_PW_OK.test(pw)) {
      toast('ZIP 密码仅支持 ASCII 字符，中文密码请切换为 .7z', 'err');
      return;
    }
    setBusy(true);
    const dict = is7z ? (level >= 9 ? '64m' : level <= 1 ? '4m' : '16m') : '16m';
    const solid = is7z ? (level >= 9 ? 'on' : 'auto') : 'auto';
    const job: CompressJob = {
      sources: items,
      output,
      format,
      level: format === 'tar' ? 0 : level,
      dict,
      solid,
      multiThread: true,
      password: pw || undefined,
      encryptHeaders: is7z && !!pw && saveBookAndHeader,
      volume: canVol && volTrim ? volTrim : undefined,
      updateMode: !!appendTo,
      purpose: appendTo ? undefined : purpose,
      excludePatterns: stripJunk ? JUNK_EXCLUDES : undefined,
    };
    const r = await window.tz.compress(job);
    if (!r.ok) { setBusy(false); toast(r.message, 'err'); return; }
    if (pw && saveBookAndHeader) {
      void window.tz.pwbookPut?.(output, basename(output), pw);
    }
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
    }, { label: basename(output), path: output, totalBytes: srcBytes ?? undefined });
    close();
  };

  const isExtraFmt = !PRIMARY_FMTS.includes(format);

  return (
    <Modal title={appendTo ? `添加到 ${basename(appendTo)}` : '新建压缩包'} icon={<IconArchive />} onClose={onClose} width={544}>
      <ModalCloseBinder bind={bindClose} />
      <div className="flex flex-col gap-3.5">
        {/* 1. 输出归档名 + 格式后缀分段 + 保存目录合一组块 */}
        {!appendTo && (
          <div className="flex flex-col gap-2 rounded-[11px] bg-muted/65 p-2.5">
            <div className="flex items-center gap-1.5 rounded-[8px] bg-background py-[3px] pl-3 pr-[3px] ring-1 ring-border focus-within:ring-2 focus-within:ring-primary/45">
              <input
                value={stemVal}
                onChange={(e) => changeStem(e.target.value)}
                placeholder="压缩包名称"
                aria-label="压缩包名称"
                className="h-[30px] min-w-0 flex-1 border-0 bg-transparent text-[13.5px] font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
              />
              <div className="inline-flex items-center gap-0.5 rounded-[6px] bg-muted/80 p-0.5" role="group" aria-label="压缩格式">
                {PRIMARY_FMTS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFormat(f)}
                    className={cn(
                      'h-[26px] rounded-[5px] px-2 font-mono text-[12px] font-semibold transition-colors',
                      format === f ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    .{f}
                  </button>
                ))}
                <button
                  type="button"
                  title="更多格式 (.tar.xz / .tar.bz2 / .tar)"
                  aria-label="更多格式"
                  onClick={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setMoreFmtMenu({ x: r.right - 120, y: r.bottom + 4 });
                  }}
                  className={cn(
                    'inline-flex h-[26px] items-center gap-0.5 rounded-[5px] px-1.5 font-mono text-[12px] font-semibold transition-colors',
                    isExtraFmt ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {isExtraFmt ? `.${format}` : ''}
                  <IconChevronDown className="size-3" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 px-1 text-[12px] text-secondary-foreground">
              <IconFolder className="size-3.5 shrink-0 text-muted-foreground" />
              <button
                type="button"
                onClick={() => void pickDestDir()}
                title="点击更换目标文件夹"
                className="min-w-0 flex-1 truncate text-left font-mono hover:text-foreground"
              >
                {destDir || '选择保存文件夹…'}
              </button>
              <button
                type="button"
                title="浏览另存位置"
                aria-label="另存为"
                onClick={() => void pickSaveAs()}
                className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              >
                <IconOpen className="size-3.5" />
              </button>
            </div>
            {fmtNote && (
              <div className="flex items-center gap-1.5 px-1 text-[12px] text-[color:var(--warn-ink)]">
                <IconWarn className="size-3.5 shrink-0" />
                <span>{fmtNote}</span>
              </div>
            )}
          </div>
        )}

        {/* 2. 源文件芯片舱(支持直接拖入文件) */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDropIn(true); }}
          onDragLeave={() => setDropIn(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDropIn(false);
            const p = Array.from(e.dataTransfer.files).map((f) => window.tz.pathForFile(f));
            if (p.length) setItems((prev) => [...new Set([...prev, ...p])]);
          }}
          className={cn(
            'flex min-h-[46px] items-center gap-2 rounded-[11px] bg-muted/65 px-3 py-2 transition-colors',
            dropIn && 'bg-primary/10 ring-1.5 ring-primary',
          )}
        >
          {items.length === 0 ? (
            <button
              type="button"
              onClick={() => void addFiles()}
              className="flex flex-1 items-center gap-2 py-1 text-left text-[12.5px] text-muted-foreground hover:text-foreground"
            >
              <IconAdd className="size-4 text-primary-text" />
              <span>选择或拖入要压缩的文件…</span>
            </button>
          ) : (
            <div className="flex max-h-[84px] min-w-0 flex-1 flex-wrap items-center gap-1.5 overflow-auto">
              {items.map((s) => (
                <span
                  key={s}
                  title={s}
                  className="inline-flex h-[27px] max-w-[210px] items-center gap-1.5 rounded-full bg-background px-2.5 text-[12px] font-medium text-foreground shadow-2xs ring-1 ring-border/60"
                >
                  <FileGlyph name={basename(s)} isDir={!basename(s).includes('.')} size={13} />
                  <span className="truncate">{basename(s)}</span>
                  <button
                    type="button"
                    title="移除"
                    aria-label={`移除 ${basename(s)}`}
                    onClick={() => setItems((prev) => prev.filter((x) => x !== s))}
                    className="ml-0.5 text-muted-foreground hover:text-destructive"
                  >
                    <IconClose className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void addFiles()}
              title="添加文件"
              aria-label="添加文件"
              className="grid size-7 place-items-center rounded-lg bg-background text-secondary-foreground shadow-2xs ring-1 ring-border/60 transition-colors hover:bg-accent hover:text-foreground"
            >
              <IconAdd className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void addFolder()}
              title="添加文件夹"
              aria-label="添加文件夹"
              className="grid size-7 place-items-center rounded-lg bg-background text-secondary-foreground shadow-2xs ring-1 ring-border/60 transition-colors hover:bg-accent hover:text-foreground"
            >
              <IconFolder className="size-3.5" />
            </button>
          </div>
        </div>

        {/* 3. 单行压缩强度轨道 */}
        {format !== 'tar' && (
          <div className="grid grid-cols-4 gap-1 rounded-[9px] bg-muted/65 p-[3px]" role="group" aria-label="压缩强度">
            {([
              [0, '仅存储'],
              [1, '最快'],
              [5, '标准'],
              [9, is7z ? '极限固实' : '极限'],
            ] as const).map(([v, label]) => {
              const on = level === v;
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => { levelTouched.current = true; setLevel(v); }}
                  className={cn(
                    'h-[30px] rounded-[7px] text-[12px] font-medium transition-all',
                    on ? 'bg-background font-bold text-primary-text shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {/* 3b. 跨平台发送用途预设 + 自动过滤系统垃圾开关 */}
        {!appendTo && (
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-0.5 rounded-[8px] bg-muted/65 p-[3px]" role="group" aria-label="发送用途">
              <span className="grid size-6 place-items-center text-muted-foreground" title="按接收端优化格式与兼容性">
                <IconGlobe className="size-3.5" />
              </span>
              {([
                ['general', '通用'],
                ['windows', 'Windows'],
                ['macos', 'macOS'],
                ['linux', 'Linux'],
              ] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => selectPurpose(v)}
                  className={cn(
                    'h-[24px] rounded-[6px] px-2 text-[11.5px] font-medium transition-colors',
                    purpose === v ? 'bg-background font-semibold text-primary-text shadow-2xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setStripJunk((v) => !v)}
              aria-pressed={stripJunk}
              title={stripJunk ? '已开启：自动过滤 .DS_Store / __MACOSX / Thumbs.db / desktop.ini' : '点击开启自动过滤系统垃圾文件'}
              className={cn(
                'inline-flex h-[30px] items-center gap-1.5 rounded-[8px] px-2.5 text-[11.5px] font-medium transition-colors',
                stripJunk ? 'bg-primary/10 text-primary-text' : 'bg-muted/65 text-muted-foreground hover:text-foreground',
              )}
            >
              <IconShield className="size-3.5" />
              <span>净包过滤</span>
            </button>
          </div>
        )}

        {/* 跨平台兼容性体检提示(仅检出真实风险时显现) */}
        {!appendTo && (() => {
          const realWarns = compatWarns.filter((w) => w.reason !== 'junk');
          if (!realWarns.length) return null;
          return (
            <div className="flex items-center gap-2 rounded-[9px] bg-[var(--warn-soft)] px-3 py-1.5 text-[11.5px] text-[color:var(--warn-ink)]" title={realWarns.map((w) => `${w.path}: ${w.detail}`).join('\n')}>
              <IconWarn className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                {realWarns.length} 项跨平台风险：{realWarns[0].detail}
              </span>
            </div>
          );
        })()}

        {/* 4. 同行密码(带存密码本/加密头钥匙)与分卷 */}
        {canEnc && !appendTo && (
          <div className="grid grid-cols-[1.45fr_1fr] gap-2">
            <div
              className={cn(
                'flex h-[34px] items-center gap-1.5 rounded-[8px] bg-muted/65 px-2.5 ring-1 ring-transparent focus-within:bg-background focus-within:ring-primary/45',
                format === 'zip' && password && !ZIP_PW_OK.test(password) && 'ring-destructive',
              )}
            >
              <IconLock className={cn('size-3.5 shrink-0', password ? 'text-primary-text' : 'text-muted-foreground')} />
              <input
                type={pwVisible ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="密码（留空不加密）"
                aria-label="压缩密码"
                className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-muted-foreground"
              />
              {password && (
                <>
                  <button
                    type="button"
                    title={pwVisible ? '隐藏密码' : '显示密码'}
                    aria-label="切换密码可见性"
                    onClick={() => setPwVisible((v) => !v)}
                    className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"
                  >
                    {pwVisible ? <IconEyeOff className="size-3.5" /> : <IconEye className="size-3.5" />}
                  </button>
                  <button
                    type="button"
                    title={saveBookAndHeader ? (is7z ? '已启用加密文件名并存入密码本' : '存入本机密码本') : '点击存入密码本'}
                    aria-label="存入密码本"
                    aria-pressed={saveBookAndHeader}
                    onClick={() => setSaveBookAndHeader((v) => !v)}
                    className={cn(
                      'grid size-6 shrink-0 place-items-center rounded-md transition-colors',
                      saveBookAndHeader ? 'bg-primary/15 text-primary-text' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <IconKey className="size-3.5" />
                  </button>
                </>
              )}
            </div>

            {canVol && (
              <div
                className={cn(
                  'flex h-[34px] items-center gap-1.5 rounded-[8px] bg-muted/65 px-2.5 ring-1 ring-transparent focus-within:bg-background focus-within:ring-primary/45',
                  !volumeOk && 'ring-destructive',
                )}
              >
                <IconCut className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  type="text"
                  value={volume}
                  onChange={(e) => setVolume(e.target.value)}
                  placeholder="不分卷 (如 700m)"
                  aria-label="分卷大小"
                  className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-muted-foreground"
                />
              </div>
            )}
          </div>
        )}

        {/* 5. 底栏 */}
        <div className="mt-0.5 flex items-center justify-between border-t border-border/70 pt-3.5">
          <span className="text-[12px] tabular-nums text-muted-foreground">
            {items.length > 0 ? `${items.length} 项${srcBytes != null ? ` · ${fmtBytes(srcBytes)}` : ''}` : ''}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" className="tbtn" onClick={close} disabled={busy}>取消</button>
            <button
              type="button"
              className="tbtn primary"
              onClick={() => void start()}
              disabled={busy || !items.length || (!appendTo && !stemVal.trim())}
            >
              {busy ? '启动中…' : appendTo ? '添加' : '压缩'}
            </button>
          </div>
        </div>
      </div>

      {moreFmtMenu && (
        <ContextMenu
          x={moreFmtMenu.x}
          y={moreFmtMenu.y}
          onClose={() => setMoreFmtMenu(null)}
          items={EXTRA_FMTS.map((f) => ({
            label: f.label,
            onClick: () => setFormat(f.v),
          }))}
        />
      )}
    </Modal>
  );
}
