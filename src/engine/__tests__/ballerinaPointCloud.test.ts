import { describe, expect, it } from 'vitest';
import {
  generateBallerinaPointCloudBank,
  PARTICLE_COUNT,
} from '../ballerinaPointCloud';
import { ANCHOR_IDS, PIANO_KEYS } from '../../types/marionette';

describe('ballerinaPointCloud', () => {
  const bank = generateBallerinaPointCloudBank();

  it('generates exact persistent 18,000-particle buffers across idle and all 12 poses', () => {
    expect(bank.particleCount).toBe(PARTICLE_COUNT);
    expect(bank.particleCount).toBe(18_000);
    expect(bank.seeds.length).toBe(PARTICLE_COUNT);
    expect(bank.weights.length).toBe(PARTICLE_COUNT);
    expect(bank.regions.length).toBe(PARTICLE_COUNT);
    expect(bank.rimBias.length).toBe(PARTICLE_COUNT);
    expect(bank.idlePose.positions.length).toBe(PARTICLE_COUNT * 3);
    expect(bank.keyPoses.length).toBe(PIANO_KEYS.length);

    for (let i = 0; i < PIANO_KEYS.length; i++) {
      const pose = bank.keyPoses[i];
      expect(pose).toBeDefined();
      expect(pose.keyIndex).toBe(i);
      expect(pose.kind).toBe(PIANO_KEYS[i].kind);
      expect(pose.positions.length).toBe(PARTICLE_COUNT * 3);
      expect(pose.pulledAnchors.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('contains only finite numbers in every attribute and pose position buffer', () => {
    let badMeta = 0;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      if (
        !Number.isFinite(bank.seeds[i]) ||
        !Number.isFinite(bank.weights[i]) ||
        !Number.isFinite(bank.regions[i]) ||
        !Number.isFinite(bank.rimBias[i])
      ) {
        badMeta += 1;
      }
    }
    expect(badMeta).toBe(0);

    let badPositions = 0;
    const allPoses = [bank.idlePose, ...bank.keyPoses];
    for (const pose of allPoses) {
      for (let i = 0; i < pose.positions.length; i++) {
        if (!Number.isFinite(pose.positions[i])) {
          badPositions += 1;
        }
      }
      for (const anchorId of ANCHOR_IDS) {
        const a = pose.anchors[anchorId];
        expect(a).toBeDefined();
        expect(Number.isFinite(a[0])).toBe(true);
        expect(Number.isFinite(a[1])).toBe(true);
        expect(Number.isFinite(a[2])).toBe(true);
      }
    }
    expect(badPositions).toBe(0);
  });

  it('places idle floor mist low on the floor and airborne Grand Jete above the floor', () => {
    let idleMaxY = -Infinity;
    let idleSumY = 0;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const y = bank.idlePose.positions[i * 3 + 1];
      if (y > idleMaxY) idleMaxY = y;
      idleSumY += y;
    }
    expect(idleMaxY).toBeLessThanOrEqual(0.25);
    expect(idleSumY / PARTICLE_COUNT).toBeLessThanOrEqual(0.12);

    // High Releve (key 2) reaches tall silhouette height
    let releveMaxY = -Infinity;
    const releve = bank.keyPoses[2].positions;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const y = releve[i * 3 + 1];
      if (y > releveMaxY) releveMaxY = y;
    }
    expect(releveMaxY).toBeGreaterThanOrEqual(1.65);

    // Grand Jete (key 7) body lifts cleanly off the floor (exclude outer halo dust at end)
    let jeteMinY = Infinity;
    const jete = bank.keyPoses[7].positions;
    const bodyCount = PARTICLE_COUNT - 1400;
    for (let i = 0; i < bodyCount; i++) {
      const y = jete[i * 3 + 1];
      if (y < jeteMinY) jeteMinY = y;
    }
    expect(jeteMinY).toBeGreaterThan(0.12);
  });

  it('produces distinct 3D joint anchor constellations per pose', () => {
    const arabesque = bank.keyPoses[0].anchors;
    const snapped = bank.keyPoses[1].anchors;
    const crouch = bank.keyPoses[6].anchors;

    expect(arabesque.leftWrist).not.toEqual(arabesque.rightWrist);
    expect(arabesque.chin[1]).toBeGreaterThan(crouch.chin[1]);
    expect(Math.hypot(
      arabesque.chin[0] - snapped.chin[0],
      arabesque.chin[1] - snapped.chin[1],
      arabesque.chin[2] - snapped.chin[2],
    )).toBeGreaterThan(0.08);
  });
});
