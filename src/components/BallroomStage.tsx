import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import {
  generateBallerinaPointCloudBank,
  PARTICLE_COUNT,
} from '../engine/ballerinaPointCloud';
import {
  createBallerinaMaterial,
  type BallerinaUniforms,
} from '../shaders/ballerinaShaders';
import {
  ANCHOR_IDS,
  PIANO_KEYS,
  type AnchorId,
  type MarionetteLiveState,
} from '../types/marionette';

interface BallroomStageProps {
  liveStateRef: RefObject<MarionetteLiveState>;
  poseLabel: string;
  poseTone: 'idle' | 'harmonic' | 'dissonant' | 'conflict';
}

const MAX_STRING_SLOTS = 28;
const MAX_RETICLE_SLOTS = 12;
const RELEASE_FADE_MS = 240;

const SVG_NS = 'http://www.w3.org/2000/svg';

function blendPosesInto(
  out: Float32Array,
  poses: Float32Array[],
): void {
  const n = poses.length;
  if (n === 0) return;
  if (n === 1) {
    out.set(poses[0]);
    return;
  }
  const inv = 1 / n;
  const len = out.length;
  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (let k = 0; k < n; k++) {
      sum += poses[k][i];
    }
    out[i] = sum * inv;
  }
}

function blendAnchorsInto(
  out: Record<AnchorId, THREE.Vector3>,
  anchorSets: Array<Record<AnchorId, [number, number, number]>>,
): void {
  const n = anchorSets.length;
  if (n === 0) return;
  const inv = 1 / n;
  for (const id of ANCHOR_IDS) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = 0; k < n; k++) {
      const a = anchorSets[k][id];
      x += a[0];
      y += a[1];
      z += a[2];
    }
    out[id].set(x * inv, y * inv, z * inv);
  }
}

function createZeroAnchorMap(): Record<AnchorId, THREE.Vector3> {
  return {
    leftWrist: new THREE.Vector3(),
    rightWrist: new THREE.Vector3(),
    chin: new THREE.Vector3(),
    leftAnkle: new THREE.Vector3(),
    rightAnkle: new THREE.Vector3(),
  };
}

export function BallroomStage({
  liveStateRef,
  poseLabel,
  poseTone,
}: BallroomStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const floorLineRef = useRef<SVGLineElement | null>(null);
  const floorTickLeftRef = useRef<SVGLineElement | null>(null);
  const floorTickRightRef = useRef<SVGLineElement | null>(null);
  const floorCenterDotRef = useRef<SVGCircleElement | null>(null);
  const overlaySvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const overlaySvg = overlaySvgRef.current;
    if (!container || !canvas || !overlaySvg) return;

    const bank = generateBallerinaPointCloudBank();

    // Renderer configured for crisp monochrome additive blending & locked mobile 60fps
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x050505, 1);
    renderer.setPixelRatio(pixelRatio);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 25);

    // Build persistent GPU buffers (zero per-frame uploads!)
    const startBuf = new Float32Array(bank.idlePose.positions);
    const targetBuf = new Float32Array(bank.idlePose.positions);
    const conflictBuf = new Float32Array(bank.idlePose.positions);
    const metaBuf = new Float32Array(PARTICLE_COUNT * 4);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      metaBuf[i * 4] = bank.seeds[i];
      metaBuf[i * 4 + 1] = bank.weights[i];
      metaBuf[i * 4 + 2] = bank.regions[i];
      metaBuf[i * 4 + 3] = bank.rimBias[i];
    }

    const geometry = new THREE.BufferGeometry();
    const positionAttr = new THREE.BufferAttribute(startBuf, 3);
    const targetAttr = new THREE.BufferAttribute(targetBuf, 3);
    const conflictAttr = new THREE.BufferAttribute(conflictBuf, 3);
    const metaAttr = new THREE.BufferAttribute(metaBuf, 4);

    positionAttr.setUsage(THREE.DynamicDrawUsage);
    targetAttr.setUsage(THREE.DynamicDrawUsage);
    conflictAttr.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute('position', positionAttr);
    geometry.setAttribute('aTargetPos', targetAttr);
    geometry.setAttribute('aConflictPos', conflictAttr);
    geometry.setAttribute('aMeta', metaAttr);

    const material = createBallerinaMaterial(pixelRatio, 1.0);
    const uniforms = material.uniforms as BallerinaUniforms;

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);

    // 3D anchor interpolation mirrors shader pose transitions exactly
    const startAnchors = createZeroAnchorMap();
    const targetAnchors = createZeroAnchorMap();
    const conflictAnchors = createZeroAnchorMap();
    const liveAnchors = createZeroAnchorMap();
    blendAnchorsInto(startAnchors, [bank.idlePose.anchors]);
    blendAnchorsInto(targetAnchors, [bank.idlePose.anchors]);
    blendAnchorsInto(conflictAnchors, [bank.idlePose.anchors]);
    blendAnchorsInto(liveAnchors, [bank.idlePose.anchors]);

    // Pre-allocate SVG marionette string / joint-pin / reticle DOM elements (zero React re-renders!)
    while (overlaySvg.firstChild) {
      overlaySvg.removeChild(overlaySvg.firstChild);
    }

    const stringPaths: SVGPathElement[] = [];
    for (let i = 0; i < MAX_STRING_SLOTS; i++) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', '#F5F4F0');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('opacity', '0');
      overlaySvg.appendChild(path);
      stringPaths.push(path);
    }

    const jointDots: Record<AnchorId, SVGCircleElement> = {} as Record<
      AnchorId,
      SVGCircleElement
    >;
    for (const id of ANCHOR_IDS) {
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('r', '1.6');
      dot.setAttribute('fill', '#F5F4F0');
      dot.setAttribute('opacity', '0');
      overlaySvg.appendChild(dot);
      jointDots[id] = dot;
    }

    const reticleGroups: Array<{
      g: SVGGElement;
      dot: SVGCircleElement;
      ring: SVGCircleElement;
      h1: SVGLineElement;
      h2: SVGLineElement;
      v1: SVGLineElement;
      v2: SVGLineElement;
    }> = [];
    for (let i = 0; i < MAX_RETICLE_SLOTS; i++) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('opacity', '0');
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('r', '1.6');
      dot.setAttribute('fill', '#F5F4F0');
      const ring = document.createElementNS(SVG_NS, 'circle');
      ring.setAttribute('r', '6.5');
      ring.setAttribute('fill', 'none');
      ring.setAttribute('stroke', 'rgba(245,244,240,0.45)');
      ring.setAttribute('stroke-width', '0.75');

      const mkLine = (x1: number, y1: number, x2: number, y2: number) => {
        const l = document.createElementNS(SVG_NS, 'line');
        l.setAttribute('x1', String(x1));
        l.setAttribute('y1', String(y1));
        l.setAttribute('x2', String(x2));
        l.setAttribute('y2', String(y2));
        l.setAttribute('stroke', '#F5F4F0');
        l.setAttribute('stroke-width', '1');
        return l;
      };
      const h1 = mkLine(-9, 0, -3.5, 0);
      const h2 = mkLine(3.5, 0, 9, 0);
      const v1 = mkLine(0, -9, 0, -3.5);
      const v2 = mkLine(0, 3.5, 0, 9);

      g.appendChild(ring);
      g.appendChild(h1);
      g.appendChild(h2);
      g.appendChild(v1);
      g.appendChild(v2);
      g.appendChild(dot);
      overlaySvg.appendChild(g);
      reticleGroups.push({ g, dot, ring, h1, h2, v1, v2 });
    }

    // Track stage rect & adaptive camera framing
    let stageRect = container.getBoundingClientRect();
    let baseCamZ = 4.6;
    let baseLookY = 0.94;
    let baseCamY = 1.06;

    const updateSize = () => {
      stageRect = container.getBoundingClientRect();
      const w = Math.max(1, stageRect.width);
      const h = Math.max(1, stageRect.height);
      const aspect = w / h;
      renderer.setSize(w, h, false);
      camera.aspect = aspect;
      // Pull back gracefully on narrow mobile portrait viewports so wide/tall poses clear the header & arch
      baseCamZ = 4.6 + Math.max(0, 0.85 - aspect) * 2.55;
      baseCamY = 1.12;
      baseLookY = 1.02;
      camera.updateProjectionMatrix();
      uniforms.uPointScale.value = aspect < 0.78 ? 0.86 : 0.96;
    };

    updateSize();
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);

    // Transition tracking
    let lastVersion = -1;
    let lastDissonantPulse = liveStateRef.current.dissonantPulseId;
    let morphProgress = 1;
    let morphDuration = 0.85;
    let currentMode = 2; // 0 = harmonic, 1 = dissonant, 2 = idle
    let currentDissonance = 0;
    let targetDissonance = 0;
    let currentConflict = 0;
    let targetConflict = 0;
    let currentIdle = 1;
    let targetIdle = 1;
    let shatterEnergy = 0;
    let joltEnergy = 0;
    let joltSeed = 1;

    const projTmp = new THREE.Vector3();
    const floorOrigin = new THREE.Vector3(0, 0, 0);
    const floorLeft = new THREE.Vector3(-0.92, 0, 0);
    const floorRight = new THREE.Vector3(0.92, 0, 0);

    let rafId = 0;
    let lastFrameTime = performance.now();
    let elapsed = 0;

    const snapshotCurrentPositions = () => {
      const m = morphProgress;
      const mode = currentMode;
      const conflict = currentConflict;
      const len = PARTICLE_COUNT * 3;
      const seeds = bank.seeds;
      const regions = bank.regions;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const o = i * 3;
        const seed = seeds[i];
        const region = regions[i];

        let tx = targetBuf[o];
        let ty = targetBuf[o + 1];
        let tz = targetBuf[o + 2];
        if (conflict > 0.005) {
          const wave = Math.max(
            0,
            Math.min(
              1,
              0.5 + 0.44 * Math.sin(elapsed * 11.5 + seed * 23.0 + ty * 4.8),
            ),
          );
          const mixF = Math.min(1, wave + (region === 1 ? 0.14 : 0)) * conflict;
          tx = tx + (conflictBuf[o] - tx) * mixF;
          ty = ty + (conflictBuf[o + 1] - ty) * mixF;
          tz = tz + (conflictBuf[o + 2] - tz) * mixF;
        }

        let eased = 1;
        if (mode === 0) {
          const lag = seed * 0.22 + (region === 3 ? 0.18 : region === 1 ? 0.06 : 0);
          const pm = Math.max(0, Math.min(1, (m - lag) / Math.max(0.001, 1 - lag)));
          eased = 1 - Math.pow(1 - pm, 3);
        } else if (mode === 1) {
          const lag = seed * 0.08;
          const pm = Math.max(0, Math.min(1, (m - lag) / Math.max(0.001, 1 - lag)));
          eased = 1 - Math.pow(1 - pm, 5);
        } else {
          const lag = seed * 0.34;
          const pm = Math.max(0, Math.min(1, (m - lag) / Math.max(0.001, 1 - lag)));
          eased = pm * pm * (3 - 2 * pm);
        }

        startBuf[o] = startBuf[o] + (tx - startBuf[o]) * eased;
        startBuf[o + 1] = startBuf[o + 1] + (ty - startBuf[o + 1]) * eased;
        startBuf[o + 2] = startBuf[o + 2] + (tz - startBuf[o + 2]) * eased;
      }
      if (len > 0) positionAttr.needsUpdate = true;

      for (const id of ANCHOR_IDS) {
        startAnchors[id].copy(liveAnchors[id]);
      }
    };

    const projectToViewport = (world: THREE.Vector3): { x: number; y: number } => {
      projTmp.copy(world).project(camera);
      return {
        x: stageRect.left + (projTmp.x * 0.5 + 0.5) * stageRect.width,
        y: stageRect.top + (-projTmp.y * 0.5 + 0.5) * stageRect.height,
      };
    };

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      elapsed += dt;

      const state = liveStateRef.current;

      // Refresh rect gently if layout changed (e.g. mobile URL bar collapse)
      const currentRect = container.getBoundingClientRect();
      if (
        Math.abs(currentRect.top - stageRect.top) > 0.5 ||
        Math.abs(currentRect.left - stageRect.left) > 0.5
      ) {
        stageRect = currentRect;
      }

      // Check discrete key state transitions (zero allocations per normal frame)
      if (state.version !== lastVersion) {
        const isFirst = lastVersion === -1;
        lastVersion = state.version;
        if (!isFirst) {
          snapshotCurrentPositions();
        }

        const harmonicBuffers: Float32Array[] = [];
        const dissonantBuffers: Float32Array[] = [];
        const harmonicAnchors: Array<Record<AnchorId, [number, number, number]>> = [];
        const dissonantAnchors: Array<Record<AnchorId, [number, number, number]>> = [];

        state.activeKeys.forEach((keyIndex) => {
          const pose = bank.keyPoses[keyIndex];
          if (!pose) return;
          if (pose.kind === 'harmonic') {
            harmonicBuffers.push(pose.positions);
            harmonicAnchors.push(pose.anchors);
          } else {
            dissonantBuffers.push(pose.positions);
            dissonantAnchors.push(pose.anchors);
          }
        });

        if (harmonicBuffers.length === 0 && dissonantBuffers.length === 0) {
          targetBuf.set(bank.idlePose.positions);
          targetAttr.needsUpdate = true;
          blendAnchorsInto(targetAnchors, [bank.idlePose.anchors]);
          currentMode = 2;
          morphDuration = 1.45;
          targetConflict = 0;
          targetDissonance = 0;
          targetIdle = 1;
        } else if (harmonicBuffers.length > 0 && dissonantBuffers.length === 0) {
          blendPosesInto(targetBuf, harmonicBuffers);
          targetAttr.needsUpdate = true;
          blendAnchorsInto(targetAnchors, harmonicAnchors);
          currentMode = 0;
          morphDuration = 0.78;
          targetConflict = 0;
          targetDissonance = 0;
          targetIdle = 0;
        } else if (dissonantBuffers.length > 0 && harmonicBuffers.length === 0) {
          blendPosesInto(targetBuf, dissonantBuffers);
          targetAttr.needsUpdate = true;
          blendAnchorsInto(targetAnchors, dissonantAnchors);
          currentMode = 1;
          morphDuration = 0.072; // crisp 0-80ms violent snap
          targetConflict = 0;
          targetDissonance = 1;
          targetIdle = 0;
        } else {
          // Mixed polyphony: harmonic target + dissonant conflict tug-of-war!
          blendPosesInto(targetBuf, harmonicBuffers);
          blendPosesInto(conflictBuf, dissonantBuffers);
          targetAttr.needsUpdate = true;
          conflictAttr.needsUpdate = true;
          blendAnchorsInto(targetAnchors, harmonicAnchors);
          blendAnchorsInto(conflictAnchors, dissonantAnchors);
          currentMode = state.lastStrikeKind === 'dissonant' ? 1 : 0;
          morphDuration = currentMode === 1 ? 0.075 : 0.42;
          targetConflict = 1;
          targetDissonance = 0.78;
          targetIdle = 0;
        }

        morphProgress = isFirst ? 1 : 0;
        uniforms.uMode.value = currentMode;
      }

      // Trigger shatter burst + camera micro-jolt on black-key attack
      if (state.dissonantPulseId !== lastDissonantPulse) {
        lastDissonantPulse = state.dissonantPulseId;
        shatterEnergy = 1.0;
        joltEnergy = 1.0;
        joltSeed = (joltSeed * 1.618 + elapsed) % 10;
      }

      // Advance clocks and smooth envelope scalars
      morphProgress = Math.min(1, morphProgress + dt / Math.max(0.05, morphDuration));
      shatterEnergy *= Math.exp(-dt * 8.8);
      joltEnergy *= Math.exp(-dt * 14.5);
      currentDissonance += (targetDissonance - currentDissonance) * Math.min(1, dt * 12);
      currentConflict += (targetConflict - currentConflict) * Math.min(1, dt * 10);
      currentIdle += (targetIdle - currentIdle) * Math.min(1, dt * (targetIdle > 0.5 ? 2.4 : 7.5));

      uniforms.uTime.value = elapsed;
      uniforms.uMorph.value = morphProgress;
      uniforms.uDissonance.value = currentDissonance;
      uniforms.uShatter.value = shatterEnergy;
      uniforms.uConflict.value = currentConflict;
      uniforms.uIdle.value = currentIdle;

      // Subtle breathing sway when harmonic/idle + damped sharp micro-jolt on dissonant strike
      const swayX = Math.sin(elapsed * 0.34) * 0.14 * (1 - currentDissonance * 0.6);
      const swayY = Math.sin(elapsed * 0.23) * 0.035;
      const joltX =
        Math.sin(elapsed * 79 + joltSeed) * 0.085 * joltEnergy;
      const joltY =
        Math.cos(elapsed * 67 + joltSeed * 1.7) * 0.055 * joltEnergy;

      camera.position.set(swayX + joltX, baseCamY + swayY + joltY, baseCamZ);
      camera.lookAt(joltX * 0.35, baseLookY + joltY * 0.25, 0);
      camera.rotation.z += Math.sin(elapsed * 92 + joltSeed) * 0.012 * joltEnergy;

      renderer.render(scene, camera);

      // Align architectural floor horizon line to exact projected Three.js y=0 ground plane
      projTmp.copy(floorOrigin).project(camera);
      const floorYStage = (-projTmp.y * 0.5 + 0.5) * stageRect.height;
      const floorLineEl = floorLineRef.current;
      if (floorLineEl) {
        floorLineEl.setAttribute('y1', floorYStage.toFixed(1));
        floorLineEl.setAttribute('y2', floorYStage.toFixed(1));
      }
      const centerDot = floorCenterDotRef.current;
      if (centerDot) {
        centerDot.setAttribute('cx', (stageRect.width * 0.5).toFixed(1));
        centerDot.setAttribute('cy', floorYStage.toFixed(1));
      }
      const tickL = floorTickLeftRef.current;
      if (tickL) {
        projTmp.copy(floorLeft).project(camera);
        const lx = (projTmp.x * 0.5 + 0.5) * stageRect.width;
        tickL.setAttribute('x1', lx.toFixed(1));
        tickL.setAttribute('x2', lx.toFixed(1));
        tickL.setAttribute('y1', (floorYStage - 4).toFixed(1));
        tickL.setAttribute('y2', (floorYStage + 4).toFixed(1));
      }
      const tickR = floorTickRightRef.current;
      if (tickR) {
        projTmp.copy(floorRight).project(camera);
        const rx = (projTmp.x * 0.5 + 0.5) * stageRect.width;
        tickR.setAttribute('x1', rx.toFixed(1));
        tickR.setAttribute('x2', rx.toFixed(1));
        tickR.setAttribute('y1', (floorYStage - 4).toFixed(1));
        tickR.setAttribute('y2', (floorYStage + 4).toFixed(1));
      }

      // Update live 3D joint anchors + project to viewport coordinates
      const anchorEase =
        currentMode === 1
          ? 1 - Math.pow(1 - morphProgress, 5)
          : currentMode === 0
            ? 1 - Math.pow(1 - morphProgress, 3)
            : morphProgress * morphProgress * (3 - 2 * morphProgress);

      const jointScreen: Record<AnchorId, { x: number; y: number }> = {
        leftWrist: { x: 0, y: 0 },
        rightWrist: { x: 0, y: 0 },
        chin: { x: 0, y: 0 },
        leftAnkle: { x: 0, y: 0 },
        rightAnkle: { x: 0, y: 0 },
      };

      for (const id of ANCHOR_IDS) {
        const dst = liveAnchors[id];
        const t = targetAnchors[id];
        let tx = t.x;
        let ty = t.y;
        let tz = t.z;
        if (currentConflict > 0.005) {
          const c = conflictAnchors[id];
          const w =
            (0.5 + 0.4 * Math.sin(elapsed * 12 + id.length * 2.1)) *
            currentConflict;
          tx = tx + (c.x - tx) * w;
          ty = ty + (c.y - ty) * w;
          tz = tz + (c.z - tz) * w;
        }
        dst.set(
          startAnchors[id].x + (tx - startAnchors[id].x) * anchorEase,
          startAnchors[id].y + (ty - startAnchors[id].y) * anchorEase,
          startAnchors[id].z + (tz - startAnchors[id].z) * anchorEase,
        );
        if (currentDissonance > 0.02 || currentConflict > 0.02) {
          const amp = currentDissonance * 0.012 + currentConflict * 0.016;
          dst.x += Math.sin(elapsed * 58 + id.length * 7.3) * amp;
          dst.y += Math.cos(elapsed * 52 + id.length * 5.9) * amp;
        }
        jointScreen[id] = projectToViewport(dst);
        state.lastJointScreen[id] = jointScreen[id];
      }

      // Draw active taut marionette strings + joint pins + dissolving released strings
      let stringCursor = 0;
      const pulledSet = new Set<AnchorId>();
      const reticleList = Array.from(state.pointers.values());

      for (let r = 0; r < reticleList.length; r++) {
        const reticle = reticleList[r];
        const spec = PIANO_KEYS[reticle.keyIndex];
        if (!spec) continue;
        const isDissonant = spec.kind === 'dissonant';
        const ageMs = now - reticle.pressedAt;
        const snapTaut = Math.min(1, ageMs / 55);

        for (let a = 0; a < spec.pulledAnchors.length; a++) {
          if (stringCursor >= MAX_STRING_SLOTS) break;
          const anchorId = spec.pulledAnchors[a];
          pulledSet.add(anchorId);
          const j = jointScreen[anchorId];
          const path = stringPaths[stringCursor++];

          const midX = (reticle.x + j.x) * 0.5;
          const midY = (reticle.y + j.y) * 0.5;
          let d: string;

          if (isDissonant) {
            // Sharp vibrating tension kink for harrowing black-key pulls
            const vib = Math.sin(elapsed * 74 + stringCursor * 3.7) * (3.5 + shatterEnergy * 9);
            const dx = j.x - reticle.x;
            const dy = j.y - reticle.y;
            const dist = Math.max(1, Math.hypot(dx, dy));
            const nx = -dy / dist;
            const ny = dx / dist;
            const q1x = reticle.x + dx * 0.34 + nx * vib;
            const q1y = reticle.y + dy * 0.34 + ny * vib;
            const q2x = reticle.x + dx * 0.68 - nx * vib * 0.8;
            const q2y = reticle.y + dy * 0.68 - ny * vib * 0.8;
            d = `M ${reticle.x.toFixed(1)} ${reticle.y.toFixed(1)} L ${q1x.toFixed(1)} ${q1y.toFixed(1)} L ${q2x.toFixed(1)} ${q2y.toFixed(1)} L ${j.x.toFixed(1)} ${j.y.toFixed(1)}`;
            path.setAttribute('stroke-width', '1');
            path.setAttribute('opacity', (0.76 + shatterEnergy * 0.22).toFixed(3));
          } else {
            // Razor-taut graceful silk line with tiny initial settle bow
            const bow = (1 - snapTaut) * 14 * (a % 2 === 0 ? 1 : -1);
            d = `M ${reticle.x.toFixed(1)} ${reticle.y.toFixed(1)} Q ${(midX + bow).toFixed(1)} ${midY.toFixed(1)} ${j.x.toFixed(1)} ${j.y.toFixed(1)}`;
            path.setAttribute('stroke-width', '0.75');
            path.setAttribute('opacity', (0.58 + 0.16 * snapTaut).toFixed(3));
          }
          path.setAttribute('d', d);
        }
      }

      // Render drooping & dissolving strings after key-up
      const ghostList = state.releasedStrings;
      for (let i = ghostList.length - 1; i >= 0; i--) {
        const g = ghostList[i];
        const t = (now - g.releasedAt) / RELEASE_FADE_MS;
        if (t >= 1) {
          ghostList.splice(i, 1);
          continue;
        }
        if (stringCursor >= MAX_STRING_SLOTS) continue;
        const path = stringPaths[stringCursor++];
        const droop = t * t * 34;
        const midX = (g.fromX + g.toX) * 0.5;
        const midY = (g.fromY + g.toY) * 0.5 + droop;
        path.setAttribute(
          'd',
          `M ${g.fromX.toFixed(1)} ${g.fromY.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${g.toX.toFixed(1)} ${g.toY.toFixed(1)}`,
        );
        path.setAttribute('stroke-width', g.kind === 'dissonant' ? '0.9' : '0.65');
        path.setAttribute('opacity', ((1 - t) * (1 - t) * 0.55).toFixed(3));
      }

      for (let i = stringCursor; i < MAX_STRING_SLOTS; i++) {
        stringPaths[i].setAttribute('opacity', '0');
      }

      // Update glowing pinpoint joint anchor dots
      for (const id of ANCHOR_IDS) {
        const dot = jointDots[id];
        if (pulledSet.has(id)) {
          const p = jointScreen[id];
          dot.setAttribute('cx', p.x.toFixed(1));
          dot.setAttribute('cy', p.y.toFixed(1));
          dot.setAttribute('r', currentDissonance > 0.3 ? '2.1' : '1.6');
          dot.setAttribute('opacity', '0.92');
        } else {
          dot.setAttribute('opacity', '0');
        }
      }

      // Update razor-sharp 1px crosshair stylus reticles
      for (let i = 0; i < MAX_RETICLE_SLOTS; i++) {
        const rg = reticleGroups[i];
        if (i < reticleList.length) {
          const r = reticleList[i];
          const isDiss = r.kind === 'dissonant';
          rg.g.setAttribute(
            'transform',
            `translate(${r.x.toFixed(1)} ${r.y.toFixed(1)})`,
          );
          rg.ring.setAttribute('r', isDiss ? '7.5' : '6.5');
          rg.ring.setAttribute(
            'stroke',
            isDiss ? 'rgba(245,244,240,0.82)' : 'rgba(245,244,240,0.42)',
          );
          rg.ring.setAttribute('stroke-dasharray', isDiss ? '2 2' : 'none');
          rg.g.setAttribute('opacity', '1');
        } else {
          rg.g.setAttribute('opacity', '0');
        }
      }
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, [liveStateRef]);

  return (
    <section
      ref={containerRef}
      aria-label="Ballroom stage"
      className="relative h-[68%] w-full overflow-hidden bg-[#050505]"
    >
      <canvas
        ref={canvasRef}
        id="ballroom-webgl-canvas"
        className="block h-full w-full"
      />

      {/* Ultra-thin 1px architectural ballroom framing + projected y=0 floor horizon */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        {/* Outer architectural arched proscenium */}
        <svg
          className="h-full w-full"
          viewBox="0 0 400 540"
          preserveAspectRatio="none"
        >
          <path
            d="M 18 540 L 18 138 A 182 128 0 0 1 382 138 L 382 540"
            fill="none"
            stroke="rgba(245, 244, 240, 0.16)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M 28 540 L 28 142 A 172 122 0 0 1 372 142 L 372 540"
            fill="none"
            stroke="rgba(245, 244, 240, 0.06)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          {/* Subtle crown registration mark */}
          <line
            x1="200"
            y1="2"
            x2="200"
            y2="16"
            stroke="rgba(245, 244, 240, 0.24)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* Dynamically aligned Three.js y=0 floor horizon */}
        <line
          ref={floorLineRef}
          x1="0"
          x2="100%"
          y1="82%"
          y2="82%"
          stroke="rgba(245, 244, 240, 0.14)"
          strokeWidth="1"
        />
        <line
          ref={floorTickLeftRef}
          x1="20%"
          x2="20%"
          y1="81%"
          y2="83%"
          stroke="rgba(245, 244, 240, 0.18)"
          strokeWidth="1"
        />
        <line
          ref={floorTickRightRef}
          x1="80%"
          x2="80%"
          y1="81%"
          y2="83%"
          stroke="rgba(245, 244, 240, 0.18)"
          strokeWidth="1"
        />
        <circle
          ref={floorCenterDotRef}
          cx="50%"
          cy="82%"
          r="1"
          fill="rgba(245, 244, 240, 0.34)"
        />
      </svg>

      {/* Editorial monochrome stage caption seated cleanly inside the vaulted crown */}
      <header className="pointer-events-none absolute inset-x-0 top-[max(env(safe-area-inset-top),34px)] flex flex-col items-center gap-1.5 px-6 text-center">
        <span className="font-serif text-[14px] font-light tracking-[0.2em] text-[#F5F4F0]/54">
          YourMuse
        </span>
        <span
          id="active-pose-label"
          className={[
            'font-mono text-[10px] font-normal uppercase tracking-[0.28em] transition-opacity duration-200',
            poseTone === 'idle'
              ? 'text-[#F5F4F0]/36'
              : poseTone === 'dissonant'
                ? 'text-[#F5F4F0]/95'
                : poseTone === 'conflict'
                  ? 'text-[#F5F4F0]/90'
                  : 'text-[#F5F4F0]/78',
          ].join(' ')}
        >
          {poseLabel}
        </span>
      </header>

      {/* Full-viewport synced 2D SVG marionette strings + pinpoint crosshair reticles */}
      <svg
        ref={overlaySvgRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-30 h-[100dvh] w-[100vw]"
      />
    </section>
  );
}
