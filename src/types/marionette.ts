export type AnchorId =
  | 'leftWrist'
  | 'rightWrist'
  | 'chin'
  | 'leftAnkle'
  | 'rightAnkle';

export type KeyKind = 'harmonic' | 'dissonant';

export interface KeySpec {
  index: number;
  note: string;
  displayNote: string;
  kind: KeyKind;
  poseId: string;
  poseLabel: string;
  desktopCode: string;
  desktopKey: string;
  whiteColumn?: number;
  blackBoundary?: number;
  pulledAnchors: AnchorId[];
}

export const ANCHOR_IDS: readonly AnchorId[] = [
  'leftWrist',
  'rightWrist',
  'chin',
  'leftAnkle',
  'rightAnkle',
] as const;

export const PIANO_KEYS: readonly KeySpec[] = [
  {
    index: 0,
    note: 'C4',
    displayNote: 'C',
    kind: 'harmonic',
    poseId: 'arabesque',
    poseLabel: 'Arabesque',
    desktopCode: 'KeyA',
    desktopKey: 'A',
    whiteColumn: 0,
    pulledAnchors: ['rightWrist', 'leftAnkle', 'chin'],
  },
  {
    index: 1,
    note: 'C#4',
    displayNote: 'C♯',
    kind: 'dissonant',
    poseId: 'snapped-neck',
    poseLabel: 'Snapped Neck',
    desktopCode: 'KeyW',
    desktopKey: 'W',
    blackBoundary: 1,
    pulledAnchors: ['chin', 'leftWrist', 'rightWrist'],
  },
  {
    index: 2,
    note: 'D4',
    displayNote: 'D',
    kind: 'harmonic',
    poseId: 'high-releve',
    poseLabel: 'High Relevé',
    desktopCode: 'KeyS',
    desktopKey: 'S',
    whiteColumn: 1,
    pulledAnchors: ['leftWrist', 'rightWrist', 'chin'],
  },
  {
    index: 3,
    note: 'D#4',
    displayNote: 'D♯',
    kind: 'dissonant',
    poseId: 'hyper-extended-splay',
    poseLabel: 'Hyper-Extended Splay',
    desktopCode: 'KeyE',
    desktopKey: 'E',
    blackBoundary: 2,
    pulledAnchors: ['leftWrist', 'rightWrist', 'rightAnkle'],
  },
  {
    index: 4,
    note: 'E4',
    displayNote: 'E',
    kind: 'harmonic',
    poseId: 'port-de-bras',
    poseLabel: 'Port de Bras',
    desktopCode: 'KeyD',
    desktopKey: 'D',
    whiteColumn: 2,
    pulledAnchors: ['leftWrist', 'rightWrist'],
  },
  {
    index: 5,
    note: 'F4',
    displayNote: 'F',
    kind: 'harmonic',
    poseId: 'reverence',
    poseLabel: 'Révérence',
    desktopCode: 'KeyF',
    desktopKey: 'F',
    whiteColumn: 3,
    pulledAnchors: ['leftWrist', 'rightWrist', 'chin'],
  },
  {
    index: 6,
    note: 'F#4',
    displayNote: 'F♯',
    kind: 'dissonant',
    poseId: 'clawing-crouch',
    poseLabel: 'Clawing Crouch',
    desktopCode: 'KeyT',
    desktopKey: 'T',
    blackBoundary: 4,
    pulledAnchors: ['leftWrist', 'rightWrist', 'chin'],
  },
  {
    index: 7,
    note: 'G4',
    displayNote: 'G',
    kind: 'harmonic',
    poseId: 'grand-jete',
    poseLabel: 'Grand Jeté',
    desktopCode: 'KeyG',
    desktopKey: 'G',
    whiteColumn: 4,
    pulledAnchors: ['rightWrist', 'leftAnkle', 'rightAnkle'],
  },
  {
    index: 8,
    note: 'G#4',
    displayNote: 'G♯',
    kind: 'dissonant',
    poseId: 'suspended-hang',
    poseLabel: 'Suspended Hang',
    desktopCode: 'KeyY',
    desktopKey: 'Y',
    blackBoundary: 5,
    pulledAnchors: ['leftWrist', 'rightAnkle'],
  },
  {
    index: 9,
    note: 'A4',
    displayNote: 'A',
    kind: 'harmonic',
    poseId: 'fifth-position',
    poseLabel: 'Fifth Position',
    desktopCode: 'KeyH',
    desktopKey: 'H',
    whiteColumn: 5,
    pulledAnchors: ['leftWrist', 'rightWrist', 'leftAnkle'],
  },
  {
    index: 10,
    note: 'A#4',
    displayNote: 'A♯',
    kind: 'dissonant',
    poseId: 'torsion-fracture',
    poseLabel: 'Torsion Fracture',
    desktopCode: 'KeyU',
    desktopKey: 'U',
    blackBoundary: 6,
    pulledAnchors: ['chin', 'leftWrist', 'leftAnkle'],
  },
  {
    index: 11,
    note: 'B4',
    displayNote: 'B',
    kind: 'harmonic',
    poseId: 'attitude-derriere',
    poseLabel: 'Attitude Derrière',
    desktopCode: 'KeyJ',
    desktopKey: 'J',
    whiteColumn: 6,
    pulledAnchors: ['rightWrist', 'leftAnkle', 'chin'],
  },
] as const;

export const WHITE_KEYS: readonly KeySpec[] = PIANO_KEYS.filter(
  (key) => key.kind === 'harmonic',
);

export const BLACK_KEYS: readonly KeySpec[] = PIANO_KEYS.filter(
  (key) => key.kind === 'dissonant',
);

export const DESKTOP_CODE_TO_KEY_INDEX: Readonly<Record<string, number>> =
  Object.fromEntries(PIANO_KEYS.map((key) => [key.desktopCode, key.index]));

export interface PosePointCloud {
  id: string;
  keyIndex: number; // 0..11, or -1 for idle
  label: string;
  kind: KeyKind | 'idle';
  positions: Float32Array; // length = particleCount * 3
  anchors: Record<AnchorId, [number, number, number]>;
  pulledAnchors: AnchorId[];
}

export interface BallerinaPointCloudBank {
  particleCount: number;
  seeds: Float32Array; // [0..1]
  weights: Float32Array; // luminance / size weighting
  regions: Float32Array; // 0=body/limbs, 1=tutu, 2=head/bun, 3=dust halo
  rimBias: Float32Array; // edge glow emphasis
  idlePose: PosePointCloud;
  keyPoses: PosePointCloud[]; // length 12
}

export interface PointCloudSource {
  loadBank(): BallerinaPointCloudBank | Promise<BallerinaPointCloudBank>;
}

export interface ActivePointerReticle {
  id: string;
  keyIndex: number;
  x: number;
  y: number;
  kind: KeyKind;
  pressedAt: number;
}

export interface MarionetteLiveState {
  activeKeys: Set<number>;
  activeOrder: number[];
  pointers: Map<string, ActivePointerReticle>;
  version: number;
  lastStrikeKind: KeyKind | null;
  lastStrikeTime: number;
  dissonantPulseId: number;
  releasedStrings: Array<{
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    kind: KeyKind;
    releasedAt: number;
  }>;
  lastJointScreen: Record<AnchorId, { x: number; y: number }>;
}

export function createInitialLiveState(): MarionetteLiveState {
  return {
    activeKeys: new Set(),
    activeOrder: [],
    pointers: new Map(),
    version: 0,
    lastStrikeKind: null,
    lastStrikeTime: 0,
    dissonantPulseId: 0,
    releasedStrings: [],
    lastJointScreen: {
      leftWrist: { x: 0, y: 0 },
      rightWrist: { x: 0, y: 0 },
      chin: { x: 0, y: 0 },
      leftAnkle: { x: 0, y: 0 },
      rightAnkle: { x: 0, y: 0 },
    },
  };
}
