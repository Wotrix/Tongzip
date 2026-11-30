/**
 * 高精度分格式文件图标体系 — 全定制 32×32 矢量 SVG(亮/暗双模式自适应)
 *
 * 设计细节:
 * - 立体柔光文件夹(双层压纹折耳 + 微高光顶边)
 * - 压缩包按格式差异化造型与色系: .7z(竹影紫拉链) / .zip(钴蓝拉链) / .rar(洋红三层书捆) /
 *   .tar/.gz/.xz/.bz2/.zst(翡翠/琥珀束带卷轴) / .iso/.dmg/.wim(银蓝高光光盘) / .cab/.apk/.jar(棱箱包)
 * - 常用文件 22+ 专属造型: PDF / Word / Excel / PPT / Markdown / 图片 / SVG / PSD / 视频 / 音频 /
 *   按语言细分代码(TS/JS/PY/JSON/HTML/CSS/SQL/Shell/Rust/Go/C++) / 字体(Aa) / 电子书 / 可执行程序
 * - 加密文件保留原始类型图标并在右下角叠一枚琥珀金锁徽章,一眼兼知类型与加密态
 */
import type { ArchiveEntry } from '@shared/types';
import { isArchiveExt } from '@shared/types';

function compoundExt(name: string): string {
  const lower = name.toLowerCase();
  const m = lower.match(/\.(tar\.(?:gz|bz2|xz|zst))$/);
  if (m) return m[1];
  const dot = lower.lastIndexOf('.');
  return dot > 0 ? lower.slice(dot + 1) : '';
}

interface BadgeSpec {
  /** 主色(顶部/描边/角标底色) */
  accent: string;
  /** 柔和纸面底色 */
  tint: string;
  /** 折耳/深色点缀 */
  fold: string;
  /** 底部格式短文字(3-4字符) */
  badge?: string;
  /** 内部语义图案 */
  motif:
    | 'zip' | 'rar' | 'tar' | 'disc' | 'pkg'
    | 'pdf' | 'doc' | 'sheet' | 'slide' | 'md'
    | 'image' | 'svg' | 'design' | 'video' | 'audio'
    | 'code' | 'json' | 'markup' | 'terminal' | 'db'
    | 'font' | 'book' | 'exe' | 'text' | 'plain';
}

const ARCHIVE_BADGE: Record<string, BadgeSpec> = {
  '7z': { accent: '#643ee6', tint: '#f3f0ff', fold: '#d6cbff', badge: '7Z', motif: 'zip' },
  zip: { accent: '#2563eb', tint: '#eff6ff', fold: '#bfdbfe', badge: 'ZIP', motif: 'zip' },
  zipx: { accent: '#2563eb', tint: '#eff6ff', fold: '#bfdbfe', badge: 'ZIPX', motif: 'zip' },
  rar: { accent: '#be185d', tint: '#fdf2f8', fold: '#fbcfe8', badge: 'RAR', motif: 'rar' },
  cbr: { accent: '#be185d', tint: '#fdf2f8', fold: '#fbcfe8', badge: 'CBR', motif: 'rar' },
  cbz: { accent: '#2563eb', tint: '#eff6ff', fold: '#bfdbfe', badge: 'CBZ', motif: 'zip' },
  'tar.gz': { accent: '#0d9488', tint: '#f0fdfa', fold: '#99f6e4', badge: 'TGZ', motif: 'tar' },
  tgz: { accent: '#0d9488', tint: '#f0fdfa', fold: '#99f6e4', badge: 'TGZ', motif: 'tar' },
  'tar.xz': { accent: '#0284c7', tint: '#f0f9ff', fold: '#bae6fd', badge: 'TXZ', motif: 'tar' },
  txz: { accent: '#0284c7', tint: '#f0f9ff', fold: '#bae6fd', badge: 'TXZ', motif: 'tar' },
  'tar.bz2': { accent: '#d97706', tint: '#fffbeb', fold: '#fde68a', badge: 'TBZ', motif: 'tar' },
  tbz2: { accent: '#d97706', tint: '#fffbeb', fold: '#fde68a', badge: 'TBZ', motif: 'tar' },
  'tar.zst': { accent: '#059669', tint: '#ecfdf5', fold: '#a7f3d0', badge: 'ZST', motif: 'tar' },
  tar: { accent: '#b45309', tint: '#fffbeb', fold: '#fde68a', badge: 'TAR', motif: 'tar' },
  gz: { accent: '#0d9488', tint: '#f0fdfa', fold: '#99f6e4', badge: 'GZ', motif: 'tar' },
  bz2: { accent: '#d97706', tint: '#fffbeb', fold: '#fde68a', badge: 'BZ2', motif: 'tar' },
  xz: { accent: '#0284c7', tint: '#f0f9ff', fold: '#bae6fd', badge: 'XZ', motif: 'tar' },
  zst: { accent: '#059669', tint: '#ecfdf5', fold: '#a7f3d0', badge: 'ZST', motif: 'tar' },
  lzma: { accent: '#4f46e5', tint: '#eef2ff', fold: '#c7d2fe', badge: 'LZMA', motif: 'tar' },
  cab: { accent: '#0f766e', tint: '#f0fdfa', fold: '#99f6e4', badge: 'CAB', motif: 'pkg' },
  apk: { accent: '#16a34a', tint: '#f0fdf4', fold: '#bbf7d0', badge: 'APK', motif: 'pkg' },
  jar: { accent: '#ea580c', tint: '#fff7ed', fold: '#fed7aa', badge: 'JAR', motif: 'pkg' },
  war: { accent: '#ea580c', tint: '#fff7ed', fold: '#fed7aa', badge: 'WAR', motif: 'pkg' },
  deb: { accent: '#dc2626', tint: '#fef2f2', fold: '#fecaca', badge: 'DEB', motif: 'pkg' },
  rpm: { accent: '#dc2626', tint: '#fef2f2', fold: '#fecaca', badge: 'RPM', motif: 'pkg' },
  iso: { accent: '#3b82f6', tint: '#eff6ff', fold: '#bfdbfe', badge: 'ISO', motif: 'disc' },
  dmg: { accent: '#475569', tint: '#f8fafc', fold: '#cbd5e1', badge: 'DMG', motif: 'disc' },
  wim: { accent: '#0284c7', tint: '#f0f9ff', fold: '#bae6fd', badge: 'WIM', motif: 'disc' },
  img: { accent: '#6366f1', tint: '#eef2ff', fold: '#c7d2fe', badge: 'IMG', motif: 'disc' },
  vhd: { accent: '#6366f1', tint: '#eef2ff', fold: '#c7d2fe', badge: 'VHD', motif: 'disc' },
  esd: { accent: '#0284c7', tint: '#f0f9ff', fold: '#bae6fd', badge: 'ESD', motif: 'disc' },
};

function resolveSpec(ext: string): BadgeSpec {
  if (ARCHIVE_BADGE[ext]) return ARCHIVE_BADGE[ext];
  if (ext === 'pdf') return { accent: '#dc2626', tint: '#fef2f2', fold: '#fecaca', badge: 'PDF', motif: 'pdf' };
  if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return { accent: '#2563eb', tint: '#eff6ff', fold: '#bfdbfe', badge: 'DOC', motif: 'doc' };
  if (['xls', 'xlsx', 'ods'].includes(ext)) return { accent: '#16a34a', tint: '#f0fdf4', fold: '#bbf7d0', badge: 'XLS', motif: 'sheet' };
  if (ext === 'csv') return { accent: '#15803d', tint: '#f0fdf4', fold: '#bbf7d0', badge: 'CSV', motif: 'sheet' };
  if (['ppt', 'pptx', 'odp', 'key'].includes(ext)) return { accent: '#ea580c', tint: '#fff7ed', fold: '#fed7aa', badge: 'PPT', motif: 'slide' };
  if (['md', 'mdx'].includes(ext)) return { accent: '#475569', tint: '#f8fafc', fold: '#cbd5e1', badge: 'MD', motif: 'md' };

  if (ext === 'svg') return { accent: '#d97706', tint: '#fffbeb', fold: '#fde68a', badge: 'SVG', motif: 'svg' };
  if (['psd', 'psb'].includes(ext)) return { accent: '#1d4ed8', tint: '#eff6ff', fold: '#bfdbfe', badge: 'PSD', motif: 'design' };
  if (['ai', 'eps'].includes(ext)) return { accent: '#ea580c', tint: '#fff7ed', fold: '#fed7aa', badge: 'AI', motif: 'design' };
  if (['fig', 'sketch', 'xd'].includes(ext)) return { accent: '#9333ea', tint: '#faf5ff', fold: '#e9d5ff', badge: ext.slice(0, 3).toUpperCase(), motif: 'design' };
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tiff', 'tif', 'heic', 'avif', 'cr2', 'nef'].includes(ext)) {
    return { accent: '#db2777', tint: '#fdf2f8', fold: '#fbcfe8', badge: ext === 'jpeg' ? 'JPG' : ext.slice(0, 4).toUpperCase(), motif: 'image' };
  }
  if (['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', '3gp', 'mpg', 'mpeg', 'rmvb', 'ogv'].includes(ext)) {
    return { accent: '#ea580c', tint: '#fff7ed', fold: '#fed7aa', badge: ext.slice(0, 4).toUpperCase(), motif: 'video' };
  }
  if (['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus', 'amr', 'aiff', 'ape', 'mid', 'midi'].includes(ext)) {
    return { accent: '#e11d48', tint: '#fff1f2', fold: '#fecdd3', badge: ext.slice(0, 4).toUpperCase(), motif: 'audio' };
  }

  // 代码按语言色系细分
  if (['ts', 'tsx'].includes(ext)) return { accent: '#2563eb', tint: '#eff6ff', fold: '#bfdbfe', badge: ext.toUpperCase(), motif: 'code' };
  if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return { accent: '#ca8a04', tint: '#fefce8', fold: '#fef08a', badge: 'JS', motif: 'code' };
  if (ext === 'py') return { accent: '#0284c7', tint: '#f0f9ff', fold: '#bae6fd', badge: 'PY', motif: 'code' };
  if (['json', 'jsonc', 'yaml', 'yml', 'toml', 'ini', 'env'].includes(ext)) {
    return { accent: '#0d9488', tint: '#f0fdfa', fold: '#99f6e4', badge: ext === 'yaml' ? 'YML' : ext.slice(0, 4).toUpperCase(), motif: 'json' };
  }
  if (['html', 'htm', 'xml', 'vue', 'svelte'].includes(ext)) {
    return { accent: ext === 'vue' ? '#16a34a' : '#ea580c', tint: ext === 'vue' ? '#f0fdf4' : '#fff7ed', fold: ext === 'vue' ? '#bbf7d0' : '#fed7aa', badge: ext.slice(0, 4).toUpperCase(), motif: 'markup' };
  }
  if (['css', 'scss', 'sass', 'less'].includes(ext)) return { accent: '#7c3aed', tint: '#f5f3ff', fold: '#ddd6fe', badge: 'CSS', motif: 'markup' };
  if (['sh', 'bash', 'zsh', 'bat', 'cmd', 'ps1'].includes(ext)) return { accent: '#334155', tint: '#f1f5f9', fold: '#cbd5e1', badge: ext.toUpperCase(), motif: 'terminal' };
  if (['sql', 'sqlite', 'db'].includes(ext)) return { accent: '#4f46e5', tint: '#eef2ff', fold: '#c7d2fe', badge: 'SQL', motif: 'db' };
  if (['rs', 'go', 'c', 'cpp', 'cc', 'h', 'hpp', 'java', 'kt', 'cs', 'swift', 'rb', 'php', 'lua', 'dart'].includes(ext)) {
    return { accent: '#0891b2', tint: '#ecfeff', fold: '#a5f3fc', badge: ext.slice(0, 3).toUpperCase(), motif: 'code' };
  }

  if (['ttf', 'otf', 'woff', 'woff2', 'eot', 'fon'].includes(ext)) return { accent: '#9333ea', tint: '#faf5ff', fold: '#e9d5ff', badge: 'FONT', motif: 'font' };
  if (['epub', 'mobi', 'azw', 'azw3', 'fb2'].includes(ext)) return { accent: '#7c3aed', tint: '#f5f3ff', fold: '#ddd6fe', badge: 'BOOK', motif: 'book' };
  if (['exe', 'msi', 'msix', 'dll', 'scr', 'lnk'].includes(ext)) return { accent: '#0f766e', tint: '#f0fdfa', fold: '#99f6e4', badge: ext.toUpperCase(), motif: 'exe' };
  if (['txt', 'log', 'conf', 'cfg', 'srt', 'ass', 'vtt', 'license'].includes(ext)) return { accent: '#64748b', tint: '#f8fafc', fold: '#cbd5e1', badge: ext === 'txt' ? 'TXT' : undefined, motif: 'text' };
  if (isArchiveExt(ext) || /^0\d\d$/.test(ext) || /^r\d\d$/.test(ext)) {
    return { accent: '#643ee6', tint: '#f3f0ff', fold: '#d6cbff', badge: ext.slice(0, 4).toUpperCase() || 'ARC', motif: 'zip' };
  }

  return { accent: '#71717a', tint: '#f4f4f5', fold: '#d4d4d8', motif: 'plain' };
}

/** 立体柔和文件夹 SVG */
function FolderSvg({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className="shrink-0" aria-hidden>
      <path d="M4 9.5C4 7.84 5.34 6.5 7 6.5H12.2C13.1 6.5 13.94 6.92 14.48 7.64L15.6 9.1H25C26.66 9.1 28 10.44 28 12.1V23.5C28 25.16 26.66 26.5 25 26.5H7C5.34 26.5 4 25.16 4 23.5V9.5Z" fill="#7c5cf0" opacity="0.24" />
      <path d="M4 9.5C4 7.84 5.34 6.5 7 6.5H12.1C13.02 6.5 13.88 6.94 14.42 7.68L15.45 9.1H25C26.66 9.1 28 10.44 28 12.1V13.8H4V9.5Z" fill="#7052df" />
      <rect x="3.5" y="11" width="25" height="15.5" rx="3" fill="#8b6ff5" />
      <path d="M6.5 11.75H25.5" stroke="#ffffff" strokeOpacity="0.42" strokeWidth="1" strokeLinecap="round" />
      <rect x="3.5" y="11" width="25" height="15.5" rx="3" stroke="#5a36de" strokeOpacity="0.22" strokeWidth="0.9" />
    </svg>
  );
}

/** 压缩包/光盘/文档/代码专属精雕图标 */
function FileSvg({ spec, size, encrypted, showBadge }: {
  spec: BadgeSpec; size: number; encrypted?: boolean; showBadge: boolean;
}) {
  const { accent, tint, fold, badge, motif } = spec;

  if (motif === 'disc') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className="shrink-0" aria-hidden>
        <circle cx="16" cy="16" r="12.5" fill={tint} stroke={accent} strokeWidth="1.5" />
        <path d="M16 4.2A11.8 11.8 0 0 1 26.5 10.5L19 14.5A3.6 3.6 0 0 0 16 12.4V4.2Z" fill={accent} fillOpacity="0.22" />
        <path d="M16 27.8A11.8 11.8 0 0 1 5.5 21.5L13 17.5A3.6 3.6 0 0 0 16 19.6V27.8Z" fill={accent} fillOpacity="0.16" />
        <circle cx="16" cy="16" r="4.2" fill="var(--background)" stroke={accent} strokeWidth="1.4" />
        <circle cx="16" cy="16" r="1.5" fill={accent} />
        {encrypted && <LockOverlay />}
      </svg>
    );
  }

  if (motif === 'rar') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className="shrink-0" aria-hidden>
        {/* RAR 经典三层书捆 + 金扣 */}
        <rect x="5" y="5" width="22" height="6.8" rx="2" fill="#be185d" />
        <rect x="5" y="12.6" width="22" height="6.8" rx="2" fill="#2563eb" />
        <rect x="5" y="20.2" width="22" height="6.8" rx="2" fill="#16a34a" />
        <rect x="13" y="4.2" width="6" height="23.6" rx="1.2" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.8" />
        <rect x="14.4" y="13.5" width="3.2" height="5" rx="0.9" fill="#d97706" />
        {showBadge && badge && <CornerPill text={badge} color={accent} />}
        {encrypted && <LockOverlay />}
      </svg>
    );
  }

  if (motif === 'zip' || motif === 'tar') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className="shrink-0" aria-hidden>
        {/* 压缩包主体 */}
        <path d="M7.5 3.5H19.8L25.5 9.2V25.8C25.5 27.3 24.3 28.5 22.8 28.5H7.5C6 28.5 4.8 27.3 4.8 25.8V6.2C4.8 4.7 6 3.5 7.5 3.5Z" fill={tint} stroke={accent} strokeWidth="1.4" />
        <path d="M19.5 3.6V8.4C19.5 9 20 9.5 20.6 9.5H25.4" fill={fold} stroke={accent} strokeWidth="1.3" strokeLinejoin="round" />
        {motif === 'zip' ? (
          <>
            {/* 精致错位拉链齿 + 拉头 */}
            <rect x="12.2" y="5.5" width="2.2" height="1.7" rx="0.5" fill={accent} />
            <rect x="14.4" y="7.8" width="2.2" height="1.7" rx="0.5" fill={accent} />
            <rect x="12.2" y="10.1" width="2.2" height="1.7" rx="0.5" fill={accent} />
            <rect x="14.4" y="12.4" width="2.2" height="1.7" rx="0.5" fill={accent} />
            <rect x="11.8" y="14.8" width="5.2" height="4.4" rx="1.4" fill={accent} />
            <circle cx="14.4" cy="17" r="0.95" fill="#ffffff" />
          </>
        ) : (
          <>
            {/* TAR/GZ 卷轴束带 */}
            <rect x="5.4" y="12.2" width="19.5" height="4.4" fill={accent} fillOpacity="0.18" />
            <line x1="5.4" y1="14.4" x2="24.9" y2="14.4" stroke={accent} strokeWidth="1.6" />
            <rect x="12.2" y="11.6" width="5.8" height="5.6" rx="1.3" fill={accent} />
            <rect x="13.8" y="13.2" width="2.6" height="2.4" rx="0.5" fill="#ffffff" />
          </>
        )}
        {badge && <BottomTag text={badge} color={accent} />}
        {encrypted && <LockOverlay />}
      </svg>
    );
  }

  if (motif === 'pkg') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className="shrink-0" aria-hidden>
        <path d="M16 4L26.5 9.6V22.4L16 28L5.5 22.4V9.6L16 4Z" fill={tint} stroke={accent} strokeWidth="1.45" strokeLinejoin="round" />
        <path d="M5.8 9.8L16 15.2L26.2 9.8" stroke={accent} strokeWidth="1.3" strokeLinejoin="round" />
        <path d="M16 15.2V27.6" stroke={accent} strokeWidth="1.3" />
        <path d="M10.8 6.8L21.2 12.4" stroke={accent} strokeWidth="1.3" strokeOpacity="0.55" />
        {showBadge && badge && <CornerPill text={badge} color={accent} />}
        {encrypted && <LockOverlay />}
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className="shrink-0" aria-hidden>
      {/* 通用精雕折耳文档基底 */}
      <path d="M7.5 3.5H19.8L25.5 9.2V25.8C25.5 27.3 24.3 28.5 22.8 28.5H7.5C6 28.5 4.8 27.3 4.8 25.8V6.2C4.8 4.7 6 3.5 7.5 3.5Z" fill={tint} stroke={accent} strokeOpacity="0.72" strokeWidth="1.35" />
      <path d="M19.5 3.6V8.4C19.5 9 20 9.5 20.6 9.5H25.4" fill={fold} stroke={accent} strokeOpacity="0.65" strokeWidth="1.2" strokeLinejoin="round" />

      {/* 按类型定制中央语义图形 */}
      {motif === 'pdf' && (
        <path d="M10.5 17.8C12.2 14.2 14.1 10.6 14.9 10.6C15.8 10.6 15.4 13.8 17.5 15.8C19.2 17.3 21.1 17.1 21.1 18C21.1 18.8 18.6 18.6 15.5 18.2C12.6 17.9 10.2 18.7 10.5 17.8Z" stroke={accent} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {motif === 'doc' && (
        <>
          <line x1="9" y1="12.5" x2="18" y2="12.5" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
          <line x1="9" y1="16" x2="21" y2="16" stroke={accent} strokeOpacity="0.7" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="9" y1="19.5" x2="17" y2="19.5" stroke={accent} strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
      {motif === 'sheet' && (
        <g stroke={accent} strokeWidth="1.25">
          <rect x="9" y="11.5" width="12.4" height="8" rx="1.2" fill={accent} fillOpacity="0.1" />
          <line x1="9" y1="15.5" x2="21.4" y2="15.5" />
          <line x1="14.2" y1="11.5" x2="14.2" y2="19.5" />
        </g>
      )}
      {motif === 'slide' && (
        <>
          <circle cx="15" cy="15.5" r="4.2" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.35" />
          <path d="M15 11.3V15.5H19.2" stroke={accent} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {motif === 'md' && (
        <path d="M9.5 18.5V12.5L12.5 15.8L15.5 12.5V18.5M19.5 12.5V18.2M17.7 16.4L19.5 18.4L21.3 16.4" stroke={accent} strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {motif === 'image' && (
        <>
          <circle cx="11.6" cy="12.4" r="1.7" fill={accent} />
          <path d="M8.5 19.2L12.8 14.6L16 17.6L18.4 15.2L21.8 19.2H8.5Z" fill={accent} fillOpacity="0.72" />
        </>
      )}
      {motif === 'svg' && (
        <>
          <path d="M9.5 18.5C11.5 11.5 18.8 11.5 20.8 18.5" stroke={accent} strokeWidth="1.45" strokeLinecap="round" />
          <circle cx="9.5" cy="18.5" r="1.5" fill={accent} />
          <circle cx="20.8" cy="18.5" r="1.5" fill={accent} />
          <rect x="13.7" y="10.8" width="3" height="3" rx="0.6" fill={accent} />
        </>
      )}
      {motif === 'design' && (
        <>
          <rect x="9.5" y="11.5" width="7" height="7" rx="1.4" fill={accent} fillOpacity="0.2" stroke={accent} strokeWidth="1.3" />
          <circle cx="17.8" cy="16.2" r="3.4" fill={accent} fillOpacity="0.35" stroke={accent} strokeWidth="1.3" />
        </>
      )}
      {motif === 'video' && (
        <path d="M12.5 11.8L20 15.8L12.5 19.8V11.8Z" fill={accent} stroke={accent} strokeWidth="1.2" strokeLinejoin="round" />
      )}
      {motif === 'audio' && (
        <g stroke={accent} strokeWidth="1.7" strokeLinecap="round">
          <line x1="10" y1="16.5" x2="10" y2="14.5" />
          <line x1="13" y1="18.5" x2="13" y2="12.2" />
          <line x1="16" y1="19.5" x2="16" y2="11" />
          <line x1="19" y1="17.8" x2="19" y2="13" />
        </g>
      )}
      {motif === 'code' && (
        <path d="M12.2 12.6L9.2 15.6L12.2 18.6M18 12.6L21 15.6L18 18.6M16.1 11.6L14.1 19.4" stroke={accent} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {motif === 'json' && (
        <path d="M12.6 11.5C11.2 11.5 11.2 13 11.2 14.1C11.2 15 10.4 15.5 9.8 15.5C10.4 15.5 11.2 16 11.2 16.9C11.2 18 11.2 19.5 12.6 19.5M17.6 11.5C19 11.5 19 13 19 14.1C19 15 19.8 15.5 20.4 15.5C19.8 15.5 19 16 19 16.9C19 18 19 19.5 17.6 19.5" stroke={accent} strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {motif === 'markup' && (
        <path d="M12.4 12.5L9.2 15.5L12.4 18.5M17.8 12.5L21 15.5L17.8 18.5" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {motif === 'terminal' && (
        <path d="M9.8 13L13.2 15.8L9.8 18.5M14.8 18.5H20.2" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {motif === 'db' && (
        <g stroke={accent} strokeWidth="1.35">
          <ellipse cx="15.2" cy="12.6" rx="4.8" ry="1.8" fill={accent} fillOpacity="0.18" />
          <path d="M10.4 12.6V18.2C10.4 19.2 12.5 20 15.2 20C17.9 20 20 19.2 20 18.2V12.6" />
          <path d="M10.4 15.4C10.4 16.4 12.5 17.2 15.2 17.2C17.9 17.2 20 16.4 20 15.4" />
        </g>
      )}
      {motif === 'font' && (
        <text x="15.1" y="18.2" textAnchor="middle" fill={accent} fontSize="8.8" fontWeight="700" fontFamily="Georgia, serif">Aa</text>
      )}
      {motif === 'book' && (
        <path d="M9.6 12.2H14.5C15.2 12.2 15.8 12.8 15.8 13.5V19.2C15.2 18.7 14.3 18.5 13.5 18.5H9.6V12.2ZM20.8 12.2H17.1C16.4 12.2 15.8 12.8 15.8 13.5V19.2C16.4 18.7 17.3 18.5 18.1 18.5H20.8V12.2Z" stroke={accent} strokeWidth="1.3" strokeLinejoin="round" />
      )}
      {motif === 'exe' && (
        <>
          <rect x="9.2" y="11.5" width="12" height="8" rx="1.6" fill={accent} fillOpacity="0.12" stroke={accent} strokeWidth="1.35" />
          <line x1="9.2" y1="14.2" x2="21.2" y2="14.2" stroke={accent} strokeWidth="1.2" />
          <circle cx="11.2" cy="12.9" r="0.6" fill={accent} />
          <circle cx="13" cy="12.9" r="0.6" fill={accent} />
        </>
      )}
      {(motif === 'text' || motif === 'plain') && (
        <>
          <line x1="9.2" y1="13" x2="18.8" y2="13" stroke={accent} strokeOpacity="0.7" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="9.2" y1="16.5" x2="21" y2="16.5" stroke={accent} strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="9.2" y1="20" x2="15.8" y2="20" stroke={accent} strokeOpacity="0.45" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {/* 大尺寸(>=18)展示极简格式微标,清晰识别后缀 */}
      {showBadge && badge && <BottomTag text={badge} color={accent} />}
      {encrypted && <LockOverlay />}
    </svg>
  );
}

/** 底部精致色块格式标 */
function BottomTag({ text, color }: { text: string; color: string }) {
  return (
    <g>
      <rect x="6.5" y="21.1" width="17.2" height="5.8" rx="1.8" fill={color} />
      <text
        x="15.1"
        y="25.5"
        textAnchor="middle"
        fill="#ffffff"
        fontSize={text.length > 3 ? '4.5' : '5.1'}
        fontWeight="800"
        fontFamily="ui-monospace, SFMono-Regular, Consolas, monospace"
        letterSpacing="0.03em"
      >
        {text}
      </text>
    </g>
  );
}

function CornerPill({ text, color }: { text: string; color: string }) {
  return (
    <g>
      <rect x="13" y="22" width="16.5" height="6.8" rx="2.2" fill={color} stroke="#ffffff" strokeWidth="1.1" />
      <text
        x="21.2"
        y="26.9"
        textAnchor="middle"
        fill="#ffffff"
        fontSize={text.length > 3 ? '4.4' : '5'}
        fontWeight="800"
        fontFamily="ui-monospace, SFMono-Regular, Consolas, monospace"
      >
        {text}
      </text>
    </g>
  );
}

/** 右下角琥珀金锁徽章:加密文件保留原本格式图形,同时清晰标示已加密 */
function LockOverlay() {
  return (
    <g>
      <circle cx="24.2" cy="24.2" r="5.6" fill="#d97706" stroke="#ffffff" strokeWidth="1.6" />
      <path d="M22.4 23.6V22.6C22.4 21.6 23.2 20.8 24.2 20.8C25.2 20.8 26 21.6 26 22.6V23.6" stroke="#ffffff" strokeWidth="1.25" strokeLinecap="round" />
      <rect x="21.6" y="23.5" width="5.2" height="3.8" rx="1" fill="#ffffff" />
    </g>
  );
}

export default function FileGlyph({ name, isDir, encrypted, size = 18, tag = false }: {
  name: string; isDir: boolean; encrypted?: boolean; size?: number; tag?: boolean;
}) {
  if (isDir) return <FolderSvg size={size} />;
  const ext = compoundExt(name);
  const spec = resolveSpec(ext);
  /* 归档格式在 >=16px 即显示底部色标,普通文档/代码在 >=20px 或显式 tag 时显示色标 */
  const isArc = spec.motif === 'zip' || spec.motif === 'tar' || spec.motif === 'rar';
  const showBadge = tag || (isArc ? size >= 16 : size >= 20);
  return <FileSvg spec={spec} size={size} encrypted={encrypted} showBadge={showBadge} />;
}

/** 列表行便捷入口:直接吃 ArchiveEntry */
export function EntryGlyph({ entry, size, tag }: { entry: ArchiveEntry; size?: number; tag?: boolean }) {
  return <FileGlyph name={entry.name} isDir={entry.isDir} encrypted={entry.encrypted} size={size} tag={tag} />;
}
