import React, { useEffect, useLayoutEffect, useRef } from 'react';

export interface GooeyTabItem {
  id: string;
  label: string;
}

interface GooeyTabsProps {
  items: GooeyTabItem[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}

/**
 * Sculpted Ceramic / Smoked-Glass Segmented Bar driven by a true 240Hz Spring-Damper ODE.
 * Zero cheap color gradients — recessed physical trough + elevated luminous porcelain/obsidian lens pill
 * with razor-sharp contrast in both Light & Dark modes.
 */
export const GooeyTabs: React.FC<GooeyTabsProps> = ({
  items,
  activeId,
  onChange,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pillRef = useRef<HTMLDivElement>(null);
  const phys = useRef({
    x: 0,
    vx: 0,
    w: 0,
    vw: 0,
    tx: 0,
    tw: 0,
    initialized: false,
    raf: 0,
  });

  const applyDom = (x: number, w: number, vx: number) => {
    const el = pillRef.current;
    if (!el) return;
    // Subtle physical velocity-coupled stretch (volume conservation feel, never exaggerated)
    const speedStretch = Math.min(0.055, Math.abs(vx) * 0.00008);
    el.style.width = `${Math.max(0, w)}px`;
    el.style.transform = `translate3d(${x}px, 0, 0) scaleX(${1 + speedStretch}) scaleY(${1 - speedStretch * 0.65})`;
  };

  const syncTarget = (instant = false) => {
    const el = tabRefs.current[activeId];
    // Skip measurement while hidden inside a Keep-Alive display:none tab so initialized stays accurate!
    if (!el || el.offsetWidth === 0) return;
    const p = phys.current;
    p.tx = el.offsetLeft;
    p.tw = el.offsetWidth;

    if (instant || !p.initialized) {
      p.x = p.tx;
      p.w = p.tw;
      p.vx = 0;
      p.vw = 0;
      p.initialized = true;
      applyDom(p.x, p.w, 0);
      return;
    }

    cancelAnimationFrame(p.raf);
    let lastTs = performance.now();
    const k = 320;
    const c = 2 * 0.76 * Math.sqrt(k); // Crisp tactile spring (zeta = 0.76)

    const tick = (now: number) => {
      const rawDt = Math.min(0.04, (now - lastTs) / 1000);
      lastTs = now;
      const steps = Math.max(1, Math.ceil(rawDt / (1 / 240)));
      const dt = rawDt / steps;

      for (let i = 0; i < steps; i++) {
        const ax = -k * (p.x - p.tx) - c * p.vx;
        p.vx += ax * dt;
        p.x += p.vx * dt;

        const aw = -k * (p.w - p.tw) - c * p.vw;
        p.vw += aw * dt;
        p.w += p.vw * dt;
      }

      applyDom(p.x, p.w, p.vx);

      const done =
        Math.abs(p.x - p.tx) < 0.25 &&
        Math.abs(p.vx) < 1.5 &&
        Math.abs(p.w - p.tw) < 0.25;
      if (!done) {
        p.raf = requestAnimationFrame(tick);
      } else {
        p.x = p.tx;
        p.w = p.tw;
        p.vx = 0;
        p.vw = 0;
        applyDom(p.x, p.w, 0);
      }
    };

    p.raf = requestAnimationFrame(tick);
  };

  useLayoutEffect(() => {
    syncTarget(false);
    return () => cancelAnimationFrame(phys.current.raf);
  }, [activeId, items]);

  useEffect(() => {
    const onResize = () => syncTarget(true);
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(() => {
        syncTarget(true);
      });
      ro.observe(containerRef.current);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [activeId, items]);

  return (
    <div ref={containerRef} className={`cat-trough ${className}`}>
      <div ref={pillRef} className="cat-ceramic-pill" aria-hidden="true" />
      <div className="relative z-10 flex items-center w-full">
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              ref={(el) => {
                tabRefs.current[item.id] = el;
              }}
              onClick={() => onChange(item.id)}
              className={`cat-trough-tab ${active ? 'is-active' : ''}`}
            >
              {active && <span className="cat-active-dot" aria-hidden="true" />}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
