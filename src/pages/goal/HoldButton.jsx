import { useEffect, useRef, useState } from 'react';

const HOLD_MS = 2000;

/** Fires only after being held down for two seconds while its fill grows; letting go early cancels. */
export function HoldButton({ onConfirm, disabled, children }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  const start = () => {
    if (disabled || holding) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const isHoldKey = (event) => event.key === ' ' || event.key === 'Enter';

  return <button type="button" disabled={disabled}
    className="btn btn-sm relative touch-none overflow-hidden border-primary text-primary select-none"
    onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
    onKeyDown={(event) => { if (!isHoldKey(event)) return; event.preventDefault(); if (!event.repeat) start(); }}
    onKeyUp={(event) => { if (isHoldKey(event)) { event.preventDefault(); stop(); } }} onBlur={stop}>
    <span aria-hidden className={`absolute inset-y-0 left-0 bg-primary/25 ease-linear ${holding
      ? 'w-full transition-[width] duration-[2000ms]' : 'w-0 transition-[width] duration-150'}`} />
    <span className="relative">{children}</span>
  </button>;
}
