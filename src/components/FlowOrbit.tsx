/**
 * Flow 轨道菜单 — 复刻 ArcZip 的 FlowOrbitControl 交互。
 * 围绕锚点(鼠标/文件行)呈环形分布情境操作,鼠标在环区内移动时高亮最近的一项,
 * 中心显示当前高亮项的文字标签(OrbitHoverLabel),点击扇区执行,ESC/移出关闭。
 * 与右键普通菜单并存:右键出普通菜单,悬停文件并按住 Flow 键(F)或点行尾圆钮出轨道。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface OrbitAction {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** 主操作:高亮为品牌色(ArcZip 的 FlowDefinition 首项) */
  primary?: boolean;
  /** 危险操作:红色调 */
  danger?: boolean;
}

/** 以锚点为圆心渲染环形菜单;锚点为视口坐标(clientX/clientY) */
export function FlowOrbit({ x, y, actions, title, onClose }: {
  x: number; y: number; actions: OrbitAction[]; title?: string; onClose: () => void;
}) {
  const n = actions.length;
  const R = 74;                      // 环半径
  const [active, setActive] = useState<number>(-1);
  const ref = useRef<HTMLDivElement | null>(null);

  /* 让整圈尽量落在视口内:中心向边缘回拉 */
  const cx = Math.max(R + 52, Math.min(x, window.innerWidth - R - 52));
  const cy = Math.max(R + 52, Math.min(y, window.innerHeight - R - 52));

  /* 扇区坐标:从正上方开始顺时针均分;第 0 项永远在正上方(主操作位) */
  const nodes = useMemo(() => actions.map((_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return { dx: Math.cos(a) * R, dy: Math.sin(a) * R, angle: (a * 180) / Math.PI + 90 };
  }), [n]);

  /* 鼠标在环区内移动:选角度最接近的扇区 */
  const onMove = (e: React.MouseEvent) => {
    const dx = e.clientX - cx, dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < 26) { setActive(-1); return; }         // 中心死区
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    const idx = Math.round((((deg % 360) / 360) * n)) % n;
    setActive(idx);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const cur = active >= 0 ? actions[active] : null;

  return (
    <div className="fixed inset-0 z-[120]" onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
      {/* 半透遮罩,点空白关闭 */}
      <div className="absolute inset-0 bg-foreground/5" onMouseDown={onClose} />
      <div ref={ref} className="absolute" style={{ left: cx, top: cy }} onMouseMove={onMove}>
        {/* 环轨道虚线 */}
        <div className="pointer-events-none absolute rounded-full border border-dashed border-primary/25"
          style={{ width: R * 2, height: R * 2, left: -R, top: -R }} />
        {/* 中心标签:仅显示当前高亮动作名,零冗余说明 */}
        <div className="pointer-events-none absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center"
          style={{ width: 96, height: 96 }}>
          <div className="max-w-[96px] truncate rounded-full bg-[var(--mica-bg)] px-2.5 py-1 text-[11.5px] font-semibold text-foreground shadow-sm ring-1 ring-border/70">
            {cur ? cur.label : (title ?? 'Flow')}
          </div>
        </div>
        {/* 扇区按钮 */}
        {actions.map((a, i) => {
          const p = nodes[i];
          const on = active === i;
          return (
            <button key={i} type="button"
              className={cn(
                'absolute flex size-[38px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border shadow-sm backdrop-blur transition-[background-color,border-color,color,box-shadow] duration-150',
                on ? 'scale-[1.2] border-primary bg-primary text-primary-foreground shadow-lg z-10'
                   : a.primary ? 'border-primary bg-primary text-primary-foreground shadow-md hover:scale-110'
                   : a.danger ? 'border-destructive/40 bg-destructive/10 text-destructive hover:scale-110'
                   : 'border-border bg-[var(--mica-bg)] text-foreground/80 hover:scale-110 hover:border-primary/40',
              )}
              style={{ left: p.dx, top: p.dy }}
              onMouseEnter={() => setActive(i)}
              onClick={(e) => { e.stopPropagation(); a.onClick(); onClose(); }}
              title={a.label}>
              <span className="[&_svg]:size-[17px]">{a.icon}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
