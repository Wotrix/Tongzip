/**
 * 文件类型彩色图标 — 「是什么文件就用什么图标」:一类一形一色。
 * 文件夹黄 / 归档紫 / 代码青 / 图片粉 / 音频玫 / 视频橙 / pdf红 / word蓝 / 表格绿
 * / 演示琥珀 / 电子书紫 / 字体堇 / 可执行teal / 镜像蓝 / 文本灰 / 加密警示黄
 * 图标保持线性(设计约束:细线条),tag 模式在右下角叠一层极小的格式文字,
 * 只在大图标场景开启(首页最近打开),列表/目录树里不叠以免视觉过密。
 */
import type { ArchiveEntry } from '@shared/types';
import { isArchiveExt } from '@shared/types';
import type { ComponentType, SVGProps } from 'react';
import {
  IconApp, IconArchive, IconBook, IconCode, IconDisc, IconFile, IconFileAudio, IconFileText,
  IconFileVideo, IconFolder, IconFont, IconImage, IconLock, IconSheet, IconSlide,
} from './icons';
import { cn } from '@/lib/utils';

const CODE_EXT = new Set(['ts', 'tsx', 'js', 'jsx', 'py', 'c', 'cpp', 'h', 'hpp', 'java', 'go', 'rs', 'json', 'xml', 'html', 'css', 'scss', 'sh', 'bat', 'ps1', 'vue', 'sql', 'cmd', 'lua', 'rb', 'php']);
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'tiff', 'heic', 'psd', 'ai', 'cr2', 'nef']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus', 'amr', 'aiff', 'ape', 'mid', 'midi']);
const VIDEO_EXT = new Set(['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', '3gp', 'mpg', 'mpeg', 'rmvb', 'ogv']);
const PDF_EXT = new Set(['pdf']);
const WORD_EXT = new Set(['doc', 'docx', 'rtf', 'odt']);
const SHEET_EXT = new Set(['xls', 'xlsx', 'csv', 'ods']);
const SLIDE_EXT = new Set(['ppt', 'pptx', 'odp', 'key']);
const BOOK_EXT = new Set(['epub', 'mobi', 'azw', 'azw3', 'fb2']);
const TEXT_EXT = new Set(['txt', 'md', 'log', 'ini', 'yaml', 'yml', 'toml', 'conf', 'srt', 'ass', 'vtt']);
const EXE_EXT = new Set(['exe', 'msi', 'msix', 'apk', 'deb', 'rpm', 'jar', 'dll', 'scr']);
const FONT_EXT = new Set(['ttf', 'otf', 'woff', 'woff2', 'eot', 'fon', 'fnt']);
const DISC_EXT = new Set(['iso', 'img', 'vhd', 'wim', 'esd']);

/** 右下角格式角标:只收常见压缩包/镜像,过长的后缀不做角标(放不下就失去意义) */
const TAG_EXT: Record<string, string> = {
  zip: 'ZIP', '7z': '7Z', rar: 'RAR', zipx: 'ZIPX', tar: 'TAR', gz: 'GZ', tgz: 'TGZ',
  bz2: 'BZ2', xz: 'XZ', zst: 'ZST', iso: 'ISO', cab: 'CAB', wim: 'WIM',
};

function extOf(name: string): string {
  const dot = name.toLowerCase().lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

type Glyph = { I: ComponentType<SVGProps<SVGSVGElement>>; cls: string };

function pickGlyph(e: string): Glyph {
  if (isArchiveExt(e)) return { I: IconArchive, cls: 'fx fx-archive' };
  if (PDF_EXT.has(e)) return { I: IconFileText, cls: 'fx fx-pdf' };
  if (WORD_EXT.has(e)) return { I: IconFileText, cls: 'fx fx-word' };
  if (SHEET_EXT.has(e)) return { I: IconSheet, cls: 'fx fx-sheet' };
  if (SLIDE_EXT.has(e)) return { I: IconSlide, cls: 'fx fx-slide' };
  if (BOOK_EXT.has(e)) return { I: IconBook, cls: 'fx fx-book' };
  if (IMAGE_EXT.has(e)) return { I: IconImage, cls: 'fx fx-image' };
  if (AUDIO_EXT.has(e)) return { I: IconFileAudio, cls: 'fx fx-audio' };
  if (VIDEO_EXT.has(e)) return { I: IconFileVideo, cls: 'fx fx-video' };
  if (CODE_EXT.has(e)) return { I: IconCode, cls: 'fx fx-code' };
  if (FONT_EXT.has(e)) return { I: IconFont, cls: 'fx fx-font' };
  if (EXE_EXT.has(e)) return { I: IconApp, cls: 'fx fx-exe' };
  if (DISC_EXT.has(e)) return { I: IconDisc, cls: 'fx fx-disc' };
  if (TEXT_EXT.has(e)) return { I: IconFileText, cls: 'fx fx-text' };
  return { I: IconFile, cls: 'fx fx-plain' };
}

export default function FileGlyph({ name, isDir, encrypted, size = 18, tag = false }: {
  name: string; isDir: boolean; encrypted?: boolean; size?: number; tag?: boolean;
}) {
  const style = { width: size, height: size };
  if (isDir) return <IconFolder className="fx fx-folder" style={style} />;
  if (encrypted) return <IconLock className="fx fx-enc" style={style} />;
  const e = extOf(name);
  const { I, cls } = pickGlyph(e);
  /* 角标只在 ≥22px 时给:再小就糊成一团,反而不如纯图标好认 */
  const label = tag && size >= 22 ? TAG_EXT[e] : undefined;
  if (!label) return <I className={cls} style={style} />;
  return (
    <span className={cn('fxg', cls)} style={style} aria-hidden>
      <I style={style} />
      <em className="fxg-tag" style={{ fontSize: Math.max(7, Math.round(size * .3)) }}>{label}</em>
    </span>
  );
}

/** 列表行便捷入口:直接吃 ArchiveEntry */
export function EntryGlyph({ entry, size, tag }: { entry: ArchiveEntry; size?: number; tag?: boolean }) {
  return <FileGlyph name={entry.name} isDir={entry.isDir} encrypted={entry.encrypted} size={size} tag={tag} />;
}
