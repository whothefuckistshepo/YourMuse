import {
  BLACK_KEYS,
  PIANO_KEYS,
  WHITE_KEYS,
  type ActivePointerReticle,
} from '../types/marionette';

export const THUMB_OFFSET_Y_PX = 8;
export const HYSTERESIS_PX = 7;
export const BLACK_BAND_RATIO = 0.56;
export const BLACK_HALF_WIDTH_RATIO = 0.34;

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OffsetPoint {
  stylusX: number;
  stylusY: number;
  localX: number;
  localY: number;
}

interface BoxBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function distToBox(px: number, py: number, box: BoxBounds): number {
  const dx = Math.max(box.x0 - px, 0, px - box.x1);
  const dy = Math.max(box.y0 - py, 0, py - box.y1);
  return Math.hypot(dx, dy);
}

/**
 * Computes the static, non-overlapping bounding box of a black key in local keyboard coords.
 */
export function getBlackKeyBounds(
  keyIndex: number,
  width: number,
  height: number,
): BoxBounds | null {
  const spec = PIANO_KEYS[keyIndex];
  if (!spec || spec.kind !== 'dissonant' || spec.blackBoundary === undefined) {
    return null;
  }
  const colWidth = width / WHITE_KEYS.length;
  const centerX = spec.blackBoundary * colWidth;
  const halfW = colWidth * BLACK_HALF_WIDTH_RATIO;
  return {
    x0: centerX - halfW,
    y0: 0,
    x1: centerX + halfW,
    y1: height * BLACK_BAND_RATIO,
  };
}

/**
 * Applies the -8px Y-axis thumb offset so the pinpoint contact reticle sits visibly
 * above the user's thumb tip, clamping local hit-test coordinates cleanly inside the keyboard.
 */
export function applyThumbOffset(
  clientX: number,
  clientY: number,
  rect: RectLike,
): OffsetPoint {
  const stylusX = clientX;
  const stylusY = clientY - THUMB_OFFSET_Y_PX;
  const safeWidth = Math.max(1, rect.width);
  const safeHeight = Math.max(1, rect.height);
  const localX = clamp(stylusX - rect.left, 0, safeWidth - 0.0001);
  const localY = clamp(stylusY - rect.top, 0, safeHeight - 0.0001);
  return { stylusX, stylusY, localX, localY };
}

/**
 * Full-bleed static partition hit-test covering 100% of [0, width) x [0, height)
 * with zero dead zones and zero overlap.
 */
export function hitTestKey(
  localX: number,
  localY: number,
  width: number,
  height: number,
): number {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const x = clamp(localX, 0, safeWidth - 0.0001);
  const y = clamp(localY, 0, safeHeight - 0.0001);

  if (y < safeHeight * BLACK_BAND_RATIO) {
    for (const bk of BLACK_KEYS) {
      const box = getBlackKeyBounds(bk.index, safeWidth, safeHeight);
      if (box && x >= box.x0 && x < box.x1) {
        return bk.index;
      }
    }
  }

  const colWidth = safeWidth / WHITE_KEYS.length;
  const colIndex = clamp(
    Math.floor(x / colWidth),
    0,
    WHITE_KEYS.length - 1,
  );
  return WHITE_KEYS[colIndex].index;
}

/**
 * Exact Euclidean penetration distance from (localX, localY) outside a key's static
 * shape. Returns 0 when inside the key. White keys are represented as the exact union
 * of their full-width lower band and their notched upper band between neighboring black keys.
 */
export function distanceOutsideKey(
  keyIndex: number,
  localX: number,
  localY: number,
  width: number,
  height: number,
): number {
  const spec = PIANO_KEYS[keyIndex];
  if (!spec) return Infinity;
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);

  if (spec.kind === 'dissonant') {
    const box = getBlackKeyBounds(keyIndex, safeWidth, safeHeight);
    return box ? distToBox(localX, localY, box) : Infinity;
  }

  const col = spec.whiteColumn ?? 0;
  const colWidth = safeWidth / WHITE_KEYS.length;
  const colX0 = col * colWidth;
  const colX1 = (col + 1) * colWidth;
  const blackBottom = safeHeight * BLACK_BAND_RATIO;

  // Lower full-width white key rectangle
  const lowerBox: BoxBounds = {
    x0: colX0,
    y0: blackBottom,
    x1: colX1,
    y1: safeHeight,
  };

  // Upper white key rectangle notched by adjacent static black keys
  let upperX0 = colX0;
  let upperX1 = colX1;
  for (const bk of BLACK_KEYS) {
    const bnd = bk.blackBoundary!;
    if (bnd === col) {
      upperX0 = Math.max(upperX0, bnd * colWidth + colWidth * BLACK_HALF_WIDTH_RATIO);
    } else if (bnd === col + 1) {
      upperX1 = Math.min(upperX1, bnd * colWidth - colWidth * BLACK_HALF_WIDTH_RATIO);
    }
  }
  const upperBox: BoxBounds = {
    x0: upperX0,
    y0: 0,
    x1: upperX1,
    y1: blackBottom,
  };

  return Math.min(
    distToBox(localX, localY, lowerBox),
    distToBox(localX, localY, upperBox),
  );
}

/**
 * Returns a clean viewport-space anchor for desktop keyboard reticles & strings.
 */
export function getKeyCenterAnchor(
  keyIndex: number,
  rect: RectLike,
): { x: number; y: number } {
  const spec = PIANO_KEYS[keyIndex];
  if (!spec) {
    return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
  }
  const colWidth = rect.width / WHITE_KEYS.length;
  if (spec.kind === 'dissonant' && spec.blackBoundary !== undefined) {
    return {
      x: rect.left + spec.blackBoundary * colWidth,
      y: rect.top + rect.height * (BLACK_BAND_RATIO * 0.58),
    };
  }
  const col = spec.whiteColumn ?? 0;
  return {
    x: rect.left + (col + 0.5) * colWidth,
    y: rect.top + rect.height * 0.72,
  };
}

export interface TrackerTransition {
  engagedKey: number | null;
  releasedKey: number | null;
  reticle: ActivePointerReticle | null;
}

/**
 * Reference-counted multi-touch + desktop keyboard state tracker with anti-mush
 * hysteresis so fat-finger rolls stay crisp while intentional glissandos slide smoothly.
 */
export class KeyboardTouchTracker {
  private pointerLocks = new Map<
    string,
    { keyIndex: number; x: number; y: number; pressedAt: number }
  >();
  private keyCounts = new Int32Array(PIANO_KEYS.length);

  public getKeyCount(keyIndex: number): number {
    return keyIndex >= 0 && keyIndex < this.keyCounts.length
      ? this.keyCounts[keyIndex]
      : 0;
  }

  public isKeyActive(keyIndex: number): boolean {
    return this.getKeyCount(keyIndex) > 0;
  }

  public getActiveKeys(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.keyCounts.length; i++) {
      if (this.keyCounts[i] > 0) out.push(i);
    }
    return out;
  }

  private incrementKey(keyIndex: number): boolean {
    const prev = this.keyCounts[keyIndex];
    this.keyCounts[keyIndex] = prev + 1;
    return prev === 0;
  }

  private decrementKey(keyIndex: number): boolean {
    const prev = this.keyCounts[keyIndex];
    if (prev <= 0) return false;
    const next = prev - 1;
    this.keyCounts[keyIndex] = next;
    return next === 0;
  }

  public pointerDown(
    id: string,
    clientX: number,
    clientY: number,
    rect: RectLike,
    now = performance.now(),
  ): TrackerTransition {
    // Clean up stale lock for same pointer id if any
    let releasedKey: number | null = null;
    const existing = this.pointerLocks.get(id);
    if (existing && this.decrementKey(existing.keyIndex)) {
      releasedKey = existing.keyIndex;
    }

    const pt = applyThumbOffset(clientX, clientY, rect);
    const keyIndex = hitTestKey(pt.localX, pt.localY, rect.width, rect.height);
    const newlyEngaged = this.incrementKey(keyIndex);

    this.pointerLocks.set(id, {
      keyIndex,
      x: pt.stylusX,
      y: pt.stylusY,
      pressedAt: now,
    });

    return {
      engagedKey: newlyEngaged ? keyIndex : null,
      releasedKey: releasedKey === keyIndex ? null : releasedKey,
      reticle: {
        id,
        keyIndex,
        x: pt.stylusX,
        y: pt.stylusY,
        kind: PIANO_KEYS[keyIndex].kind,
        pressedAt: now,
      },
    };
  }

  public pointerMove(
    id: string,
    clientX: number,
    clientY: number,
    rect: RectLike,
    now = performance.now(),
  ): TrackerTransition {
    const lock = this.pointerLocks.get(id);
    if (!lock) {
      return { engagedKey: null, releasedKey: null, reticle: null };
    }

    const pt = applyThumbOffset(clientX, clientY, rect);
    const candidate = hitTestKey(pt.localX, pt.localY, rect.width, rect.height);

    let engagedKey: number | null = null;
    let releasedKey: number | null = null;

    if (candidate !== lock.keyIndex) {
      const outsideDist = distanceOutsideKey(
        lock.keyIndex,
        pt.localX,
        pt.localY,
        rect.width,
        rect.height,
      );
      if (outsideDist >= HYSTERESIS_PX) {
        if (this.decrementKey(lock.keyIndex)) {
          releasedKey = lock.keyIndex;
        }
        lock.keyIndex = candidate;
        lock.pressedAt = now;
        if (this.incrementKey(candidate)) {
          engagedKey = candidate;
        }
      }
    }

    lock.x = pt.stylusX;
    lock.y = pt.stylusY;

    return {
      engagedKey,
      releasedKey,
      reticle: {
        id,
        keyIndex: lock.keyIndex,
        x: lock.x,
        y: lock.y,
        kind: PIANO_KEYS[lock.keyIndex].kind,
        pressedAt: lock.pressedAt,
      },
    };
  }

  public pointerUp(id: string): TrackerTransition {
    const lock = this.pointerLocks.get(id);
    if (!lock) {
      return { engagedKey: null, releasedKey: null, reticle: null };
    }
    this.pointerLocks.delete(id);
    const releasedKey = this.decrementKey(lock.keyIndex) ? lock.keyIndex : null;
    return { engagedKey: null, releasedKey, reticle: null };
  }

  public desktopDown(
    id: string,
    keyIndex: number,
    rect: RectLike,
    now = performance.now(),
  ): TrackerTransition {
    if (this.pointerLocks.has(id)) {
      return { engagedKey: null, releasedKey: null, reticle: null };
    }
    const anchor = getKeyCenterAnchor(keyIndex, rect);
    const newlyEngaged = this.incrementKey(keyIndex);
    this.pointerLocks.set(id, {
      keyIndex,
      x: anchor.x,
      y: anchor.y,
      pressedAt: now,
    });
    return {
      engagedKey: newlyEngaged ? keyIndex : null,
      releasedKey: null,
      reticle: {
        id,
        keyIndex,
        x: anchor.x,
        y: anchor.y,
        kind: PIANO_KEYS[keyIndex].kind,
        pressedAt: now,
      },
    };
  }

  public desktopUp(id: string): TrackerTransition {
    return this.pointerUp(id);
  }

  public clear(): number[] {
    const released: number[] = [];
    for (let i = 0; i < this.keyCounts.length; i++) {
      if (this.keyCounts[i] > 0) released.push(i);
      this.keyCounts[i] = 0;
    }
    this.pointerLocks.clear();
    return released;
  }
}
