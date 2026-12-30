import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { audioEngine } from '../engine/audioEngine';
import {
  BLACK_BAND_RATIO,
  type KeyboardTouchTracker,
} from '../engine/keyboardHitTest';
import {
  BLACK_KEYS,
  PIANO_KEYS,
  WHITE_KEYS,
  type MarionetteLiveState,
} from '../types/marionette';

interface PianoKeyboardProps {
  trackerRef: React.RefObject<KeyboardTouchTracker>;
  liveStateRef: React.RefObject<MarionetteLiveState>;
  activeKeys: Set<number>;
  onKeyEngage: (keyIndex: number) => void;
  onKeyRelease: (keyIndex: number) => void;
  onSurfaceMount?: (el: HTMLDivElement | null) => void;
}

export function PianoKeyboard({
  trackerRef,
  liveStateRef,
  activeKeys,
  onKeyEngage,
  onKeyRelease,
  onSurfaceMount,
}: PianoKeyboardProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);

  const setSurfaceRef = useCallback(
    (el: HTMLDivElement | null) => {
      surfaceRef.current = el;
      onSurfaceMount?.(el);
    },
    [onSurfaceMount],
  );

  const spawnGhostStringsForPointer = useCallback(
    (pointerId: string, now: number) => {
      const state = liveStateRef.current;
      const existing = state.pointers.get(pointerId);
      if (!existing) return;
      const spec = PIANO_KEYS[existing.keyIndex];
      if (!spec) return;
      for (const anchorId of spec.pulledAnchors) {
        const j = state.lastJointScreen[anchorId];
        if (!j) continue;
        state.releasedStrings.push({
          fromX: existing.x,
          fromY: existing.y,
          toX: j.x,
          toY: j.y,
          kind: spec.kind,
          releasedAt: now,
        });
      }
      if (state.releasedStrings.length > 18) {
        state.releasedStrings.splice(0, state.releasedStrings.length - 18);
      }
    },
    [liveStateRef],
  );

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const el = surfaceRef.current;
      if (!el) return;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic events
      }
      const rect = el.getBoundingClientRect();
      const now = performance.now();
      const id = `p:${e.pointerId}`;
      const res = trackerRef.current.pointerDown(
        id,
        e.clientX,
        e.clientY,
        rect,
        now,
      );

      if (res.reticle) {
        liveStateRef.current.pointers.set(id, res.reticle);
      }
      if (res.releasedKey !== null) {
        onKeyRelease(res.releasedKey);
      }
      if (res.engagedKey !== null) {
        onKeyEngage(res.engagedKey);
      }
    },
    [liveStateRef, onKeyEngage, onKeyRelease, trackerRef],
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const id = `p:${e.pointerId}`;
      const state = liveStateRef.current;
      if (!state.pointers.has(id)) return;
      const el = surfaceRef.current;
      if (!el) return;
      e.preventDefault();

      const rect = el.getBoundingClientRect();
      const now = performance.now();
      const prev = state.pointers.get(id);
      const res = trackerRef.current.pointerMove(
        id,
        e.clientX,
        e.clientY,
        rect,
        now,
      );

      if (prev && res.reticle && res.reticle.keyIndex !== prev.keyIndex) {
        spawnGhostStringsForPointer(id, now);
      }

      if (res.reticle) {
        state.pointers.set(id, res.reticle);
      }
      if (res.releasedKey !== null) {
        onKeyRelease(res.releasedKey);
      }
      if (res.engagedKey !== null) {
        onKeyEngage(res.engagedKey);
      }
    },
    [
      liveStateRef,
      onKeyEngage,
      onKeyRelease,
      spawnGhostStringsForPointer,
      trackerRef,
    ],
  );

  const handlePointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const id = `p:${e.pointerId}`;
      const now = performance.now();
      spawnGhostStringsForPointer(id, now);
      liveStateRef.current.pointers.delete(id);

      const res = trackerRef.current.pointerUp(id);
      if (res.releasedKey !== null) {
        onKeyRelease(res.releasedKey);
      }
    },
    [liveStateRef, onKeyRelease, spawnGhostStringsForPointer, trackerRef],
  );

  return (
    <section
      aria-label="Piano keyboard"
      className="relative h-[32%] w-full border-t border-[#F5F4F0]/18 bg-[#050505] pb-[env(safe-area-inset-bottom)]"
    >
      {/* Full-bleed static hitbox surface — 100% coverage, zero dead zones */}
      <div
        ref={setSurfaceRef}
        id="piano-keyboard-surface"
        onTouchStart={() => audioEngine.unlockSync()}
        onTouchEnd={() => audioEngine.unlockSync()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        className="relative h-full w-full touch-none select-none"
      >
        {/* Visual Layer: Delicate architectural white-on-black keys (pointer-events: none) */}
        <div className="pointer-events-none grid h-full w-full grid-cols-7">
          {WHITE_KEYS.map((key) => {
            const active = activeKeys.has(key.index);
            return (
              <div
                key={key.index}
                data-key-index={key.index}
                data-active={active ? 'true' : 'false'}
                className="piano-key-visual relative flex h-full flex-col items-center justify-end pb-[10%]"
              >
                {/* Delicate vertical hairline stem */}
                <div
                  className={[
                    'absolute top-0 bottom-[26%] w-px transition-all duration-75',
                    active
                      ? 'bg-[#F5F4F0] shadow-[0_0_8px_rgba(245,244,240,0.65)]'
                      : 'bg-[#F5F4F0]/18',
                  ].join(' ')}
                />

                {/* Minimal architectural base keycap tick */}
                <div
                  className={[
                    'relative mb-2.5 h-[14px] w-[54%] max-w-[34px] border-t transition-all duration-75',
                    active
                      ? 'border-[#F5F4F0] bg-[#F5F4F0]/90'
                      : 'border-[#F5F4F0]/42 bg-transparent',
                  ].join(' ')}
                />

                {/* Tiny uppercase monospace note label */}
                <span
                  className={[
                    'font-mono text-[10px] font-normal uppercase tracking-[0.2em] transition-colors duration-75',
                    active ? 'text-[#F5F4F0]' : 'text-[#F5F4F0]/46',
                  ].join(' ')}
                >
                  {key.displayNote}
                </span>

                {/* Desktop hint shown only on fine-pointer hover devices */}
                <span className="desktop-key-hint mt-0.5 font-mono text-[9px] font-light tracking-[0.18em] text-[#F5F4F0]/22">
                  {key.desktopKey}
                </span>
              </div>
            );
          })}
        </div>

        {/* 5 Dissonant Black Keys: stark floating monoliths centered on 2+3 boundaries */}
        {BLACK_KEYS.map((key) => {
          const active = activeKeys.has(key.index);
          const leftPercent = ((key.blackBoundary ?? 1) / WHITE_KEYS.length) * 100;
          return (
            <div
              key={key.index}
              data-key-index={key.index}
              data-active={active ? 'true' : 'false'}
              style={{
                left: `${leftPercent}%`,
                height: `${BLACK_BAND_RATIO * 100}%`,
              }}
              className="piano-key-visual pointer-events-none absolute top-0 flex w-[9.5%] max-w-[38px] -translate-x-1/2 flex-col items-center justify-start pt-0"
            >
              {/* Slender inverted stem + hollow/inverted stark dissonant monolith */}
              <div
                className={[
                  'relative flex h-[78%] w-full flex-col items-center justify-end border border-t-0 pb-2 transition-all duration-75',
                  active
                    ? 'border-[#F5F4F0] bg-[#F5F4F0] text-[#050505]'
                    : 'border-[#F5F4F0]/36 bg-[#050505] text-[#F5F4F0]/64',
                ].join(' ')}
              >
                {/* Sharp geometric diamond tension node */}
                <div
                  className={[
                    'mb-2 h-[6px] w-[6px] rotate-45 border transition-colors duration-75',
                    active
                      ? 'border-[#050505] bg-[#050505]'
                      : 'border-[#F5F4F0]/62 bg-transparent',
                  ].join(' ')}
                />
                <span className="font-mono text-[9px] font-normal tracking-[0.06em]">
                  {key.displayNote}
                </span>
                <span
                  className={[
                    'desktop-key-hint mt-0.5 font-mono text-[8px] font-light',
                    active ? 'text-[#050505]/70' : 'text-[#F5F4F0]/26',
                  ].join(' ')}
                >
                  {key.desktopKey}
                </span>
              </div>
            </div>
          );
        })}

        {/* Delicate keycaps — pure negative space, zero colliding legends */}
      </div>
    </section>
  );
}
