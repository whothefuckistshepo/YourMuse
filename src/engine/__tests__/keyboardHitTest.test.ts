import { describe, expect, it } from 'vitest';
import {
  applyThumbOffset,
  distanceOutsideKey,
  hitTestKey,
  HYSTERESIS_PX,
  KeyboardTouchTracker,
  THUMB_OFFSET_Y_PX,
  type RectLike,
} from '../keyboardHitTest';
import { PIANO_KEYS } from '../../types/marionette';

const RECT: RectLike = { left: 0, top: 580, width: 390, height: 260 };

describe('keyboardHitTest', () => {
  it('partitions 100% of the keyboard area with zero dead zones and all 12 keys reachable', () => {
    const seen = new Set<number>();
    for (let y = 0; y < RECT.height; y += 2) {
      for (let x = 0; x < RECT.width; x += 2) {
        const key = hitTestKey(x, y, RECT.width, RECT.height);
        expect(Number.isInteger(key)).toBe(true);
        expect(key).toBeGreaterThanOrEqual(0);
        expect(key).toBeLessThan(PIANO_KEYS.length);
        // Point inside hit-tested key must report exact distance 0
        expect(distanceOutsideKey(key, x, y, RECT.width, RECT.height)).toBeCloseTo(
          0,
          5,
        );
        seen.add(key);
      }
    }
    expect(seen.size).toBe(12);
  });

  it('applies -8px upward thumb offset and clamps cleanly to keyboard bounds', () => {
    const mid = applyThumbOffset(120, 680, RECT);
    expect(mid.stylusX).toBe(120);
    expect(mid.stylusY).toBe(680 - THUMB_OFFSET_Y_PX);
    expect(mid.localY).toBe(680 - THUMB_OFFSET_Y_PX - RECT.top);

    const nearTop = applyThumbOffset(50, RECT.top + 2, RECT);
    expect(nearTop.stylusY).toBe(RECT.top + 2 - THUMB_OFFSET_Y_PX);
    expect(nearTop.localY).toBe(0);

    const pastBottom = applyThumbOffset(50, RECT.top + RECT.height + 30, RECT);
    expect(pastBottom.localY).toBeLessThan(RECT.height);
  });

  it('enforces anti-mush hysteresis (blocks slight thumb roll < 7px, glides at >= 7px)', () => {
    const tracker = new KeyboardTouchTracker();
    const colWidth = RECT.width / 7;
    // Start inside C4 (column 0) in the lower white-only band
    const startY = RECT.top + RECT.height * 0.8 + THUMB_OFFSET_Y_PX;
    const down = tracker.pointerDown('p:1', colWidth * 0.5, startY, RECT, 100);
    expect(down.engagedKey).toBe(0);

    // Roll 5px past boundary into D4 column (< 7px hysteresis) -> must stay locked on C4
    const roll = tracker.pointerMove('p:1', colWidth + 5, startY, RECT, 120);
    expect(roll.engagedKey).toBeNull();
    expect(roll.releasedKey).toBeNull();
    expect(roll.reticle?.keyIndex).toBe(0);
    expect(tracker.isKeyActive(0)).toBe(true);
    expect(tracker.isKeyActive(2)).toBe(false);

    // Deliberate slide >= 7px past boundary -> switches crisply to D4 (key 2)
    const slide = tracker.pointerMove(
      'p:1',
      colWidth + HYSTERESIS_PX + 0.5,
      startY,
      RECT,
      140,
    );
    expect(slide.releasedKey).toBe(0);
    expect(slide.engagedKey).toBe(2);
    expect(slide.reticle?.keyIndex).toBe(2);
    expect(tracker.isKeyActive(0)).toBe(false);
    expect(tracker.isKeyActive(2)).toBe(true);
  });

  it('supports multi-touch chords and reference-counted release on shared keys', () => {
    const tracker = new KeyboardTouchTracker();
    const colWidth = RECT.width / 7;
    const lowerY = RECT.top + RECT.height * 0.8 + THUMB_OFFSET_Y_PX;
    const upperY = RECT.top + RECT.height * 0.25 + THUMB_OFFSET_Y_PX;

    // Two pointers press C4 (key 0)
    const p1 = tracker.pointerDown('p:1', colWidth * 0.35, lowerY, RECT, 0);
    const p2 = tracker.pointerDown('p:2', colWidth * 0.45, lowerY, RECT, 5);
    expect(p1.engagedKey).toBe(0);
    expect(p2.engagedKey).toBeNull();
    expect(tracker.getKeyCount(0)).toBe(2);

    // Third pointer simultaneously hits C#4 (key 1)
    const p3 = tracker.pointerDown('p:3', colWidth * 1.0, upperY, RECT, 10);
    expect(p3.engagedKey).toBe(1);
    expect(tracker.getActiveKeys()).toEqual([0, 1]);

    // Lifting first C4 pointer must keep C4 sounding
    const up1 = tracker.pointerUp('p:1');
    expect(up1.releasedKey).toBeNull();
    expect(tracker.isKeyActive(0)).toBe(true);

    // Lifting second C4 pointer releases C4 while keeping C#4 active
    const up2 = tracker.pointerUp('p:2');
    expect(up2.releasedKey).toBe(0);
    expect(tracker.isKeyActive(0)).toBe(false);
    expect(tracker.isKeyActive(1)).toBe(true);

    // Lifting C#4 pointer releases everything
    const up3 = tracker.pointerUp('p:3');
    expect(up3.releasedKey).toBe(1);
    expect(tracker.getActiveKeys()).toEqual([]);
  });
});
