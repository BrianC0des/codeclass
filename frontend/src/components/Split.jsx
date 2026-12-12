import { useState } from 'react';

// Remembered pane size in percent.
export function usePane(key, initial) {
  const [size, setSize] = useState(() => {
    try { return Number(window.localStorage.getItem(key)) || initial; } catch { return initial; }
  });
  return [size, (next) => {
    const value = Math.max(15, Math.min(80, next));
    setSize(value);
    try { window.localStorage.setItem(key, String(value)); } catch { /* storage unavailable */ }
  }];
}

// Divider between two panes; drag it or use the arrow keys. `direction` is "v" (left|right) or "h" (top|bottom).
export function Split({ direction, size, onSize, label }) {
  const vertical = direction === 'v';
  const onPointerDown = (e) => {
    const box = e.currentTarget.parentElement.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const el = e.currentTarget;
    const move = (ev) => onSize(vertical
      ? ((ev.clientX - box.left) / box.width) * 100
      : ((box.bottom - ev.clientY) / box.height) * 100);
    const stop = () => { el.removeEventListener('pointermove', move); el.removeEventListener('lostpointercapture', stop); };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', stop);
  };
  const onKeyDown = (e) => {
    const step = { ArrowLeft: -3, ArrowRight: 3, ArrowUp: 3, ArrowDown: -3 }[e.key];
    if (!step || vertical !== /Left|Right/.test(e.key)) return;
    e.preventDefault();
    onSize(size + step);
  };
  return (
    <div
      className={`ws-split ${direction}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(size)}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  );
}
