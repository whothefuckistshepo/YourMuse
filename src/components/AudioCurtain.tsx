import { useCallback, useEffect, useRef, useState } from 'react';

interface AudioCurtainProps {
  onUnlock: () => void | Promise<void>;
  onDismissed?: () => void;
}

export function AudioCurtain({ onUnlock, onDismissed }: AudioCurtainProps) {
  const [exiting, setExiting] = useState(false);
  const [unmounted, setUnmounted] = useState(false);
  const enteredRef = useRef(false);

  const primeUnlock = useCallback(() => {
    void onUnlock();
  }, [onUnlock]);

  const handleEnter = useCallback(() => {
    void onUnlock();
    if (enteredRef.current) return;
    enteredRef.current = true;
    setExiting(true);
    onDismissed?.();
  }, [onDismissed, onUnlock]);

  useEffect(() => {
    if (!exiting) return;
    const timer = window.setTimeout(() => {
      setUnmounted(true);
    }, 780);
    return () => window.clearTimeout(timer);
  }, [exiting]);

  useEffect(() => {
    if (exiting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleEnter();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exiting, handleEnter]);

  if (unmounted) return null;

  return (
    <div
      id="audio-curtain-enter"
      role="button"
      tabIndex={0}
      aria-label="Touch to enter the ballroom"
      onTouchStart={primeUnlock}
      onPointerDown={primeUnlock}
      onTouchEnd={handleEnter}
      onClick={handleEnter}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleEnter();
        }
      }}
      className={[
        'fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-[#050505] text-[#F5F4F0]',
        'transition-opacity duration-700 ease-out focus:outline-none',
        exiting ? 'pointer-events-none opacity-0' : 'opacity-100',
      ].join(' ')}
    >
      {/* Ultra-thin 1px arched proscenium architectural frame */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
        viewBox="0 0 400 800"
        preserveAspectRatio="none"
      >
        <path
          d="M 28 764 L 28 214 A 172 172 0 0 1 372 214 L 372 764"
          fill="none"
          stroke="rgba(245, 244, 240, 0.16)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M 40 764 L 40 220 A 160 160 0 0 1 360 220 L 360 764"
          fill="none"
          stroke="rgba(245, 244, 240, 0.07)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1="14"
          y1="764"
          x2="386"
          y2="764"
          stroke="rgba(245, 244, 240, 0.14)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        <circle
          cx="200"
          cy="42"
          r="1.5"
          fill="rgba(245, 244, 240, 0.4)"
        />
      </svg>

      <div className="relative z-10 flex flex-col items-center px-8 text-center">
        <span className="mb-6 font-mono text-[10px] font-light uppercase tracking-[0.34em] text-[#F5F4F0]/45">
          Nocturne I &nbsp;&middot;&nbsp; One Octave
        </span>

        <h1 className="font-serif text-[clamp(3.2rem,14vw,5rem)] font-light leading-none tracking-[0.14em] text-[#F5F4F0]">
          YourMuse
        </h1>

        <div className="my-7 h-px w-14 bg-[#F5F4F0]/22" />

        <p className="font-serif text-[1.15rem] font-light italic tracking-[0.08em] text-[#F5F4F0]/68">
          Marionette Solo
        </p>

        <span className="curtain-prompt mt-14 font-mono text-[10px] font-normal uppercase tracking-[0.28em] text-[#F5F4F0]/80">
          Touch to Enter the Ballroom
        </span>
      </div>
    </div>
  );
}
