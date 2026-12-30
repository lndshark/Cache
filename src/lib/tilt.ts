import type { CSSProperties, PointerEvent } from 'react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Returns CSS custom property styles for staggered entrance animations.
 */
export function staggerStyle(index: number, maxIndex = 18): CSSProperties {
  return {
    '--stagger-i': Math.max(0, Math.min(index, maxIndex)),
  } as CSSProperties;
}

/**
 * Zero-re-render pointer-tracking 3D tilt handlers that write CSS variables
 * directly to the hovered card element for 60fps hover tilt + specular sheen.
 */
export function getCardTiltHandlers(maxTiltDeg = 7, liftPx = -4, scaleOnHover = 1.018) {
  return {
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch' || prefersReducedMotion()) return;
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const rx = (0.5 - py) * 2 * maxTiltDeg;
      const ry = (px - 0.5) * 2 * maxTiltDeg;
      el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
      el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
      el.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
      el.style.setProperty('--ty', `${liftPx}px`);
      el.style.setProperty('--ts', `${scaleOnHover}`);
      el.dataset.tilting = 'true';
    },
    onPointerLeave: (e: PointerEvent<HTMLElement>) => {
      const el = e.currentTarget;
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
      el.style.setProperty('--ty', '0px');
      el.style.setProperty('--ts', '1');
      delete el.dataset.tilting;
    },
  };
}
