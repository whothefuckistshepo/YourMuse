import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioCurtain } from './components/AudioCurtain';
import { BallroomStage } from './components/BallroomStage';
import { PianoKeyboard } from './components/PianoKeyboard';
import { audioEngine } from './engine/audioEngine';
import { KeyboardTouchTracker } from './engine/keyboardHitTest';
import {
  createInitialLiveState,
  DESKTOP_CODE_TO_KEY_INDEX,
  PIANO_KEYS,
} from './types/marionette';

type PoseTone = 'idle' | 'harmonic' | 'dissonant' | 'conflict';

function summarizePose(activeOrder: number[]): {
  label: string;
  tone: PoseTone;
} {
  if (activeOrder.length === 0) {
    return { label: 'Stillness', tone: 'idle' };
  }

  let hasHarmonic = false;
  let hasDissonant = false;
  for (const idx of activeOrder) {
    const spec = PIANO_KEYS[idx];
    if (!spec) continue;
    if (spec.kind === 'harmonic') hasHarmonic = true;
    else hasDissonant = true;
  }

  const latest = PIANO_KEYS[activeOrder[activeOrder.length - 1]];
  if (hasHarmonic && hasDissonant) {
    return {
      label: `Fractured ${latest?.poseLabel ?? 'Harmony'}`,
      tone: 'conflict',
    };
  }

  if (hasDissonant) {
    return { label: latest?.poseLabel ?? 'Fracture', tone: 'dissonant' };
  }

  return { label: latest?.poseLabel ?? 'Poise', tone: 'harmonic' };
}

export function App() {
  const liveStateRef = useRef(createInitialLiveState());
  const trackerRef = useRef(new KeyboardTouchTracker());
  const keyboardSurfaceRef = useRef<HTMLDivElement | null>(null);
  const unlockedRef = useRef(false);

  const [activeKeys, setActiveKeys] = useState<Set<number>>(() => new Set());
  const [curtainDismissed, setCurtainDismissed] = useState(false);
  const [audioRunning, setAudioRunning] = useState<boolean>(() =>
    audioEngine.isRunning(),
  );
  const [poseStatus, setPoseStatus] = useState<{
    label: string;
    tone: PoseTone;
  }>({ label: 'Stillness', tone: 'idle' });

  useEffect(() => audioEngine.subscribeState(setAudioRunning), []);

  // Automatically recover AudioContext after iOS Control Center / sleep / app switching
  useEffect(() => {
    const resumeIfNeeded = () => {
      if (unlockedRef.current && audioEngine.getContextState() !== 'running') {
        audioEngine.unlockSync();
      }
    };
    window.addEventListener('touchstart', resumeIfNeeded, {
      capture: true,
      passive: true,
    });
    window.addEventListener('touchend', resumeIfNeeded, {
      capture: true,
      passive: true,
    });
    window.addEventListener('click', resumeIfNeeded, {
      capture: true,
      passive: true,
    });
    return () => {
      window.removeEventListener('touchstart', resumeIfNeeded, { capture: true });
      window.removeEventListener('touchend', resumeIfNeeded, { capture: true });
      window.removeEventListener('click', resumeIfNeeded, { capture: true });
    };
  }, []);

  const syncUiFromLiveState = useCallback(() => {
    const state = liveStateRef.current;
    setActiveKeys(new Set(state.activeKeys));
    setPoseStatus(summarizePose(state.activeOrder));
  }, []);

  const handleUnlock = useCallback(() => {
    unlockedRef.current = true;
    audioEngine.unlockSync();
    void audioEngine.unlock();
  }, []);

  const handleCurtainDismissed = useCallback(() => {
    setCurtainDismissed(true);
  }, []);

  const handleKeyEngage = useCallback(
    (keyIndex: number) => {
      const spec = PIANO_KEYS[keyIndex];
      if (!spec) return;
      const state = liveStateRef.current;
      const now = performance.now();

      if (!state.activeKeys.has(keyIndex)) {
        state.activeKeys.add(keyIndex);
        state.activeOrder.push(keyIndex);
        state.version += 1;
        state.lastStrikeKind = spec.kind;
        state.lastStrikeTime = now;
        if (spec.kind === 'dissonant') {
          state.dissonantPulseId += 1;
        }
        syncUiFromLiveState();
      }

      unlockedRef.current = true;
      audioEngine.unlockSync();
      audioEngine.noteOn(keyIndex);
    },
    [syncUiFromLiveState],
  );

  const handleKeyRelease = useCallback(
    (keyIndex: number) => {
      const state = liveStateRef.current;
      if (state.activeKeys.delete(keyIndex)) {
        state.activeOrder = state.activeOrder.filter((k) => k !== keyIndex);
        state.version += 1;
        syncUiFromLiveState();
      }
      audioEngine.noteOff(keyIndex);
    },
    [syncUiFromLiveState],
  );

  const releaseAll = useCallback(() => {
    const state = liveStateRef.current;
    const now = performance.now();

    state.pointers.forEach((reticle) => {
      const spec = PIANO_KEYS[reticle.keyIndex];
      if (!spec) return;
      for (const anchorId of spec.pulledAnchors) {
        const j = state.lastJointScreen[anchorId];
        if (!j) continue;
        state.releasedStrings.push({
          fromX: reticle.x,
          fromY: reticle.y,
          toX: j.x,
          toY: j.y,
          kind: spec.kind,
          releasedAt: now,
        });
      }
    });
    state.pointers.clear();

    const cleared = trackerRef.current.clear();
    if (cleared.length > 0 || state.activeKeys.size > 0) {
      state.activeKeys.clear();
      state.activeOrder = [];
      state.version += 1;
      syncUiFromLiveState();
    }
    audioEngine.releaseAll();
  }, [syncUiFromLiveState]);

  const handleKeyboardSurfaceMount = useCallback((el: HTMLDivElement | null) => {
    keyboardSurfaceRef.current = el;
  }, []);

  // Desktop keyboard fallback (A, W, S, E, D, F, T, G, Y, H, U, J)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const keyIndex = DESKTOP_CODE_TO_KEY_INDEX[e.code];
      if (keyIndex === undefined) return;
      e.preventDefault();

      const el = keyboardSurfaceRef.current;
      const rect = el
        ? el.getBoundingClientRect()
        : {
            left: 0,
            top: window.innerHeight * 0.68,
            width: window.innerWidth,
            height: window.innerHeight * 0.32,
          };

      const id = `k:${keyIndex}`;
      const res = trackerRef.current.desktopDown(
        id,
        keyIndex,
        rect,
        performance.now(),
      );
      if (res.reticle) {
        liveStateRef.current.pointers.set(id, res.reticle);
      }
      if (res.engagedKey !== null) {
        handleKeyEngage(res.engagedKey);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const keyIndex = DESKTOP_CODE_TO_KEY_INDEX[e.code];
      if (keyIndex === undefined) return;
      const id = `k:${keyIndex}`;
      const state = liveStateRef.current;
      const existing = state.pointers.get(id);
      if (existing) {
        const spec = PIANO_KEYS[existing.keyIndex];
        const now = performance.now();
        if (spec) {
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
        }
        state.pointers.delete(id);
      }

      const res = trackerRef.current.desktopUp(id);
      if (res.releasedKey !== null) {
        handleKeyRelease(res.releasedKey);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) releaseAll();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [handleKeyEngage, handleKeyRelease, releaseAll]);

  return (
    <main className="relative flex h-[100dvh] w-[100vw] flex-col overflow-hidden bg-[#050505]">
      <BallroomStage
        liveStateRef={liveStateRef}
        poseLabel={poseStatus.label}
        poseTone={poseStatus.tone}
      />
      <PianoKeyboard
        trackerRef={trackerRef}
        liveStateRef={liveStateRef}
        activeKeys={activeKeys}
        onKeyEngage={handleKeyEngage}
        onKeyRelease={handleKeyRelease}
        onSurfaceMount={handleKeyboardSurfaceMount}
      />

      {/* Whisper-quiet monochrome animated film grain */}
      <div aria-hidden="true" className="film-grain" />

      {/* Subtle recovery tap target if mobile OS leaves Web Audio suspended/interrupted */}
      {curtainDismissed && !audioRunning && (
        <button
          id="audio-resume-pill"
          type="button"
          onTouchStart={handleUnlock}
          onTouchEnd={handleUnlock}
          onClick={handleUnlock}
          className="fixed right-3 top-[max(env(safe-area-inset-top),14px)] z-40 cursor-pointer border border-[#F5F4F0]/35 bg-[#050505]/90 px-2.5 py-1 font-mono text-[9px] font-normal uppercase tracking-[0.22em] text-[#F5F4F0]/88"
        >
          Sound Muted — Tap
        </button>
      )}

      {/* Mobile-safe Audio Unlock Curtain */}
      <AudioCurtain
        onUnlock={handleUnlock}
        onDismissed={handleCurtainDismissed}
      />
    </main>
  );
}

export default App;
