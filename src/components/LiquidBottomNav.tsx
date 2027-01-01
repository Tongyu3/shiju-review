import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { IconGrid, IconHome, IconLayers, IconSpeaker } from './Icons';

export type NavTabKey = 'home' | 'import' | 'studio' | 'player';

interface LiquidBottomNavProps {
  activeTab: NavTabKey;
  onChange: (tab: NavTabKey) => void;
}

const NAV_ITEMS: Array<{ key: NavTabKey; label: string; Icon: React.FC<{ className?: string }> }> = [
  { key: 'home', label: '书架', Icon: IconHome },
  { key: 'import', label: '拆句', Icon: IconGrid },
  { key: 'studio', label: '拼卡', Icon: IconLayers },
  { key: 'player', label: '朗读', Icon: IconSpeaker },
];

/**
 * Architectural Liquid Glass Floating Bottom Dock
 * Driven by true 240Hz Spring-Damper physics with a crisp refractive lens pill
 * (elevated translucent glass rim + optical top catch-light, zero muddy smears).
 */
export const LiquidBottomNav: React.FC<LiquidBottomNavProps> = ({ activeTab, onChange }) => {
  const navRef = useRef<HTMLElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lensRef = useRef<HTMLDivElement>(null);
  const phys = useRef({
    x: 0,
    vx: 0,
    w: 0,
    tx: 0,
    tw: 0,
    initialized: false,
    raf: 0,
  });

  const applyDom = (x: number, w: number, vx: number) => {
    const el = lensRef.current;
    if (!el) return;
    const stretch = Math.min(0.08, Math.abs(vx) * 0.0001);
    el.style.width = `${Math.max(0, w)}px`;
    el.style.transform = `translate3d(${x}px, 0, 0) scaleX(${1 + stretch}) scaleY(${1 - stretch * 0.65})`;
  };

  const syncTarget = (instant = false) => {
    const el = btnRefs.current[activeTab];
    if (!el || el.offsetWidth === 0) return;
    const p = phys.current;
    p.tx = el.offsetLeft;
    p.tw = el.offsetWidth;

    if (instant || !p.initialized) {
      p.x = p.tx;
      p.w = p.tw;
      p.vx = 0;
      p.initialized = true;
      applyDom(p.x, p.w, 0);
      return;
    }

    cancelAnimationFrame(p.raf);
    let lastTs = performance.now();
    const k = 290;
    const c = 2 * 0.72 * Math.sqrt(k);

    const tick = (now: number) => {
      const rawDt = Math.min(0.04, (now - lastTs) / 1000);
      lastTs = now;
      const steps = Math.max(1, Math.ceil(rawDt / (1 / 240)));
      const dt = rawDt / steps;

      for (let i = 0; i < steps; i++) {
        const ax = -k * (p.x - p.tx) - c * p.vx;
        p.vx += ax * dt;
        p.x += p.vx * dt;
      }

      applyDom(p.x, p.tw, p.vx);

      if (Math.abs(p.x - p.tx) > 0.25 || Math.abs(p.vx) > 1.5) {
        p.raf = requestAnimationFrame(tick);
      } else {
        p.x = p.tx;
        p.vx = 0;
        applyDom(p.x, p.tw, 0);
      }
    };

    p.raf = requestAnimationFrame(tick);
  };

  useLayoutEffect(() => {
    syncTarget(false);
    return () => cancelAnimationFrame(phys.current.raf);
  }, [activeTab]);

  useEffect(() => {
    const onResize = () => syncTarget(true);
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && navRef.current) {
      ro = new ResizeObserver(() => syncTarget(true));
      ro.observe(navRef.current);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [activeTab]);

  return (
    <nav
      ref={navRef}
      className="absolute inset-x-3.5 p-1.5 rounded-[28px] liquid-dock z-20"
      style={{ bottom: 'calc(var(--safe-bottom, 0px) + 12px)' }}
    >
      {/* Crisp Sculpted Liquid-Glass Active Lens */}
      <div ref={lensRef} className="liquid-dock-lens" aria-hidden="true" />

      {/* Interactive Tab Buttons */}
      <div className="relative z-10 grid grid-cols-4 items-center">
        {NAV_ITEMS.map(({ key, label, Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              ref={(el) => {
                btnRefs.current[key] = el;
              }}
              onClick={() => onChange(key)}
              className={`py-2 flex flex-col items-center justify-center gap-0.5 rounded-[22px] text-[11px] transition-all duration-200 ${
                active ? 'font-semibold' : 'font-medium'
              }`}
              style={{
                color: active ? 'var(--app-dock-active)' : 'var(--app-nav-inactive)',
              }}
            >
              <Icon
                className={`w-[19px] h-[19px] transition-transform duration-200 ${
                  active ? '-translate-y-0.5 scale-[1.06]' : ''
                }`}
              />
              <span className="leading-none">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
