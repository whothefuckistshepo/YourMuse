import * as THREE from 'three';
import {
  PIANO_KEYS,
  type AnchorId,
  type BallerinaPointCloudBank,
  type PointCloudSource,
  type PosePointCloud,
} from '../types/marionette';

export const PARTICLE_COUNT = 18_000;

const DEG = Math.PI / 180;

// Exact partition totaling 18,000 particles
const COUNT_HEAD = 1100;
const COUNT_BUN = 350;
const COUNT_NECK = 350;
const COUNT_TORSO = 3000;
const COUNT_TUTU_LAYERS = [1800, 1600, 1400] as const; // 4,800
const COUNT_UPPER_ARM = 640;
const COUNT_FOREARM = 580;
const COUNT_HAND = 380; // 1,600 per arm => 3,200
const COUNT_THIGH = 740;
const COUNT_CALF = 720;
const COUNT_FOOT = 440; // 1,900 per leg => 3,800
const COUNT_HALO = 1400;

const TOTAL_CHECK =
  COUNT_HEAD +
  COUNT_BUN +
  COUNT_NECK +
  COUNT_TORSO +
  COUNT_TUTU_LAYERS[0] +
  COUNT_TUTU_LAYERS[1] +
  COUNT_TUTU_LAYERS[2] +
  (COUNT_UPPER_ARM + COUNT_FOREARM + COUNT_HAND) * 2 +
  (COUNT_THIGH + COUNT_CALF + COUNT_FOOT) * 2 +
  COUNT_HALO;

if (TOTAL_CHECK !== PARTICLE_COUNT) {
  throw new Error(
    `Ballerina particle budget mismatch: expected ${PARTICLE_COUNT}, got ${TOTAL_CHECK}`,
  );
}

type Vec3 = [number, number, number];

interface PoseSpec {
  id: string;
  keyIndex: number;
  label: string;
  kind: 'harmonic' | 'dissonant';
  pulledAnchors: AnchorId[];
  normalizeToFloor: boolean;
  pelvisPos: Vec3;
  pelvisRot: Vec3; // Euler degrees (X pitch, Y yaw, Z roll)
  lumbarRot: Vec3;
  thoraxRot: Vec3;
  neckRot: Vec3;
  headRot: Vec3;
  leftShoulderRot: Vec3;
  leftElbowRot: Vec3;
  leftWristRot: Vec3;
  rightShoulderRot: Vec3;
  rightElbowRot: Vec3;
  rightWristRot: Vec3;
  leftHipRot: Vec3;
  leftKneeRot: Vec3;
  leftAnkleRot: Vec3;
  rightHipRot: Vec3;
  rightKneeRot: Vec3;
  rightAnkleRot: Vec3;
  tutuTiltX: number; // degrees
  tutuTiltZ: number; // degrees
  tutuRadius: number;
  tutuDroop: number;
  tutuFracture: number; // 0 = classical lace, 1 = shredded jagged
  clawFactor: number; // 0 = delicate ballet hand, 1 = curled claw
}

interface JointTransform {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

interface SolvedSkeleton {
  pelvis: JointTransform;
  lumbar: JointTransform;
  thorax: JointTransform;
  neck: JointTransform;
  head: JointTransform;
  leftShoulder: JointTransform;
  leftElbow: JointTransform;
  leftWrist: JointTransform;
  leftHandTip: THREE.Vector3;
  rightShoulder: JointTransform;
  rightElbow: JointTransform;
  rightWrist: JointTransform;
  rightHandTip: THREE.Vector3;
  leftHip: JointTransform;
  leftKnee: JointTransform;
  leftAnkle: JointTransform;
  leftToeTip: THREE.Vector3;
  rightHip: JointTransform;
  rightKnee: JointTransform;
  rightAnkle: JointTransform;
  rightToeTip: THREE.Vector3;
  anchors: Record<AnchorId, Vec3>;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function eulerToQuat(deg: Vec3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(deg[0] * DEG, deg[1] * DEG, deg[2] * DEG, 'YXZ'),
  );
}

function childJoint(
  parent: JointTransform,
  localOffset: Vec3,
  localRotDeg: Vec3,
): JointTransform {
  const offset = new THREE.Vector3(localOffset[0], localOffset[1], localOffset[2]);
  offset.applyQuaternion(parent.quat);
  const pos = parent.pos.clone().add(offset);
  const quat = parent.quat.clone().multiply(eulerToQuat(localRotDeg));
  return { pos, quat };
}

function transformLocal(joint: JointTransform, local: Vec3): THREE.Vector3 {
  return new THREE.Vector3(local[0], local[1], local[2])
    .applyQuaternion(joint.quat)
    .add(joint.pos);
}

// Anatomical segment lengths (meters-like stage units, total standing height ~1.72..1.88 en pointe)
const LEN_LUMBAR = 0.14;
const LEN_THORAX = 0.24;
const LEN_NECK = 0.095;
const LEN_UPPER_ARM = 0.28;
const LEN_FOREARM = 0.26;
const LEN_HAND = 0.12;
const LEN_THIGH = 0.42;
const LEN_CALF = 0.41;
const LEN_FOOT = 0.16;

function solveSkeleton(spec: PoseSpec): SolvedSkeleton {
  const pelvis: JointTransform = {
    pos: new THREE.Vector3(spec.pelvisPos[0], spec.pelvisPos[1], spec.pelvisPos[2]),
    quat: eulerToQuat(spec.pelvisRot),
  };

  const lumbar = childJoint(pelvis, [0, LEN_LUMBAR, 0], spec.lumbarRot);
  const thorax = childJoint(lumbar, [0, LEN_THORAX, 0], spec.thoraxRot);
  const neck = childJoint(thorax, [0, 0.075, 0], spec.neckRot);
  const head = childJoint(neck, [0, LEN_NECK, 0.006], spec.headRot);

  // Left side (+X when facing +Z)
  const leftShoulder = childJoint(thorax, [0.145, 0.02, -0.008], spec.leftShoulderRot);
  const leftElbow = childJoint(leftShoulder, [0, -LEN_UPPER_ARM, 0], spec.leftElbowRot);
  const leftWrist = childJoint(leftElbow, [0, -LEN_FOREARM, 0], spec.leftWristRot);
  const leftHandTip = transformLocal(leftWrist, [0, -LEN_HAND, 0.015]);

  // Right side (-X when facing +Z)
  const rightShoulder = childJoint(thorax, [-0.145, 0.02, -0.008], spec.rightShoulderRot);
  const rightElbow = childJoint(rightShoulder, [0, -LEN_UPPER_ARM, 0], spec.rightElbowRot);
  const rightWrist = childJoint(rightElbow, [0, -LEN_FOREARM, 0], spec.rightWristRot);
  const rightHandTip = transformLocal(rightWrist, [0, -LEN_HAND, 0.015]);

  // Legs
  const leftHip = childJoint(pelvis, [0.092, -0.04, 0], spec.leftHipRot);
  const leftKnee = childJoint(leftHip, [0, -LEN_THIGH, 0], spec.leftKneeRot);
  const leftAnkle = childJoint(leftKnee, [0, -LEN_CALF, 0], spec.leftAnkleRot);
  const leftToeTip = transformLocal(leftAnkle, [0, -LEN_FOOT, 0.032]);

  const rightHip = childJoint(pelvis, [-0.092, -0.04, 0], spec.rightHipRot);
  const rightKnee = childJoint(rightHip, [0, -LEN_THIGH, 0], spec.rightKneeRot);
  const rightAnkle = childJoint(rightKnee, [0, -LEN_CALF, 0], spec.rightAnkleRot);
  const rightToeTip = transformLocal(rightAnkle, [0, -LEN_FOOT, 0.032]);

  const chinVec = transformLocal(head, [0, -0.012, 0.088]);

  return {
    pelvis,
    lumbar,
    thorax,
    neck,
    head,
    leftShoulder,
    leftElbow,
    leftWrist,
    leftHandTip,
    rightShoulder,
    rightElbow,
    rightWrist,
    rightHandTip,
    leftHip,
    leftKnee,
    leftAnkle,
    leftToeTip,
    rightHip,
    rightKnee,
    rightAnkle,
    rightToeTip,
    anchors: {
      leftWrist: [leftWrist.pos.x, leftWrist.pos.y, leftWrist.pos.z],
      rightWrist: [rightWrist.pos.x, rightWrist.pos.y, rightWrist.pos.z],
      chin: [chinVec.x, chinVec.y, chinVec.z],
      leftAnkle: [leftAnkle.pos.x, leftAnkle.pos.y, leftAnkle.pos.z],
      rightAnkle: [rightAnkle.pos.x, rightAnkle.pos.y, rightAnkle.pos.z],
    },
  };
}

// 12 expressive pose definitions (7 classical harmonic + 5 harrowing dissonant)
// Coordinate note: facing +Z; +X is dancer's left, -X is dancer's right.
// Shoulder X negative lifts forward; Z positive raises left arm outward, Z negative raises right arm outward.
// Hip X negative swings leg forward; X positive extends leg back (arabesque). Knee X positive bends shin back.
const POSE_SPECS: readonly PoseSpec[] = [
  // 0: C4 — Arabesque (turned 70° so the iconic horizontal sweep spans across X!)
  {
    id: 'arabesque',
    keyIndex: 0,
    label: 'Arabesque',
    kind: 'harmonic',
    pulledAnchors: ['rightWrist', 'leftAnkle', 'chin'],
    normalizeToFloor: true,
    pelvisPos: [0, 0.98, 0],
    pelvisRot: [14, -72, 0],
    lumbarRot: [10, 6, 0],
    thoraxRot: [8, 12, 0],
    neckRot: [-18, 14, 0],
    headRot: [-10, 12, -4],
    leftShoulderRot: [68, 0, 16],
    leftElbowRot: [-10, 0, 0],
    leftWristRot: [-8, 0, 0],
    rightShoulderRot: [-112, 10, -8],
    rightElbowRot: [-8, 0, 0],
    rightWristRot: [-10, 0, 0],
    leftHipRot: [82, 0, 6],
    leftKneeRot: [4, 0, 0],
    leftAnkleRot: [20, 0, 0],
    rightHipRot: [-14, -8, -3],
    rightKneeRot: [2, 0, 0],
    rightAnkleRot: [6, 0, 0],
    tutuTiltX: -12,
    tutuTiltZ: 0,
    tutuRadius: 0.48,
    tutuDroop: 0.05,
    tutuFracture: 0,
    clawFactor: 0,
  },
  // 1: C#4 — Snapped Neck (violent backward head snap, crooked jammed elbows, shredded tutu)
  {
    id: 'snapped-neck',
    keyIndex: 1,
    label: 'Snapped Neck',
    kind: 'dissonant',
    pulledAnchors: ['chin', 'leftWrist', 'rightWrist'],
    normalizeToFloor: true,
    pelvisPos: [0.02, 0.93, 0],
    pelvisRot: [-10, 12, 14],
    lumbarRot: [-22, -8, -18],
    thoraxRot: [-18, -10, 16],
    neckRot: [-46, 18, 28],
    headRot: [-42, -12, 22],
    leftShoulderRot: [-35, 22, 126],
    leftElbowRot: [-95, 0, -34],
    leftWristRot: [68, 0, 20],
    rightShoulderRot: [-18, -28, -118],
    rightElbowRot: [-82, 0, 42],
    rightWristRot: [74, 0, -25],
    leftHipRot: [-12, 18, 12],
    leftKneeRot: [26, 0, -14],
    leftAnkleRot: [-18, 0, 12],
    rightHipRot: [18, -14, -18],
    rightKneeRot: [34, 0, 18],
    rightAnkleRot: [12, 0, -16],
    tutuTiltX: 16,
    tutuTiltZ: -20,
    tutuRadius: 0.44,
    tutuDroop: 0.02,
    tutuFracture: 0.95,
    clawFactor: 0.85,
  },
  // 2: D4 — High Relevé (tall luminous crown overhead, tight en pointe)
  {
    id: 'high-releve',
    keyIndex: 2,
    label: 'High Relevé',
    kind: 'harmonic',
    pulledAnchors: ['leftWrist', 'rightWrist', 'chin'],
    normalizeToFloor: true,
    pelvisPos: [0, 1.02, 0],
    pelvisRot: [0, 6, 0],
    lumbarRot: [-4, 0, 0],
    thoraxRot: [-6, -6, 0],
    neckRot: [-6, 4, 4],
    headRot: [-8, 6, 6],
    leftShoulderRot: [-16, 12, 154],
    leftElbowRot: [0, 0, -36],
    leftWristRot: [0, 0, -24],
    rightShoulderRot: [-16, -12, -154],
    rightElbowRot: [0, 0, 36],
    rightWristRot: [0, 0, 24],
    leftHipRot: [0, 14, 1.5],
    leftKneeRot: [2, 0, 0],
    leftAnkleRot: [4, 0, 0],
    rightHipRot: [0, -14, -1.5],
    rightKneeRot: [2, 0, 0],
    rightAnkleRot: [4, 0, 0],
    tutuTiltX: 0,
    tutuTiltZ: 0,
    tutuRadius: 0.47,
    tutuDroop: 0.07,
    tutuFracture: 0,
    clawFactor: 0,
  },
  // 3: D#4 — Hyper-Extended Splay (wrenched asymmetric shoulders, inverted limbs, buckled knees)
  {
    id: 'hyper-extended-splay',
    keyIndex: 3,
    label: 'Hyper-Extended Splay',
    kind: 'dissonant',
    pulledAnchors: ['leftWrist', 'rightWrist', 'rightAnkle'],
    normalizeToFloor: true,
    pelvisPos: [0, 0.87, 0],
    pelvisRot: [18, -16, -16],
    lumbarRot: [-28, 22, 14],
    thoraxRot: [-20, -18, 22],
    neckRot: [12, 34, -36],
    headRot: [-22, 20, -24],
    leftShoulderRot: [42, -32, 134],
    leftElbowRot: [34, 0, 46],
    leftWristRot: [-65, 0, 30],
    rightShoulderRot: [52, 26, -104],
    rightElbowRot: [38, 0, -52],
    rightWristRot: [72, 0, -26],
    leftHipRot: [-18, 32, 34],
    leftKneeRot: [42, 0, -32],
    leftAnkleRot: [-14, 0, 26],
    rightHipRot: [22, -26, -42],
    rightKneeRot: [48, 0, 28],
    rightAnkleRot: [-24, 0, -22],
    tutuTiltX: -14,
    tutuTiltZ: 22,
    tutuRadius: 0.5,
    tutuDroop: -0.05,
    tutuFracture: 1.0,
    clawFactor: 0.9,
  },
  // 4: E4 — Port de Bras (classical épaulement, sweeping crescent arm, delicate tendu)
  {
    id: 'port-de-bras',
    keyIndex: 4,
    label: 'Port de Bras',
    kind: 'harmonic',
    pulledAnchors: ['leftWrist', 'rightWrist'],
    normalizeToFloor: true,
    pelvisPos: [0, 0.97, 0],
    pelvisRot: [0, -18, 2],
    lumbarRot: [-4, 10, -6],
    thoraxRot: [-4, 14, -8],
    neckRot: [6, -16, 10],
    headRot: [6, -18, 8],
    leftShoulderRot: [-20, 10, 148],
    leftElbowRot: [-12, 0, -40],
    leftWristRot: [-8, 0, -16],
    rightShoulderRot: [-18, 12, -88],
    rightElbowRot: [-18, 0, 12],
    rightWristRot: [6, 0, 8],
    leftHipRot: [-22, 16, 20],
    leftKneeRot: [4, 0, 0],
    leftAnkleRot: [22, 0, 0],
    rightHipRot: [0, -12, -4],
    rightKneeRot: [2, 0, 0],
    rightAnkleRot: [4, 0, 0],
    tutuTiltX: 2,
    tutuTiltZ: 4,
    tutuRadius: 0.48,
    tutuDroop: 0.08,
    tutuFracture: 0,
    clawFactor: 0,
  },
  // 5: F4 — Révérence (deep curtsy, bowed serenely, arms opening like wings)
  {
    id: 'reverence',
    keyIndex: 5,
    label: 'Révérence',
    kind: 'harmonic',
    pulledAnchors: ['leftWrist', 'rightWrist', 'chin'],
    normalizeToFloor: true,
    pelvisPos: [0, 0.74, 0],
    pelvisRot: [18, -24, 0],
    lumbarRot: [18, 10, 0],
    thoraxRot: [22, 12, 0],
    neckRot: [14, -8, 4],
    headRot: [16, -6, 6],
    leftShoulderRot: [-28, -14, 72],
    leftElbowRot: [-22, 0, -12],
    leftWristRot: [-10, 0, -14],
    rightShoulderRot: [-36, 18, -64],
    rightElbowRot: [-24, 0, 16],
    rightWristRot: [-12, 0, 16],
    leftHipRot: [-42, 16, 10],
    leftKneeRot: [34, 0, 0],
    leftAnkleRot: [18, 0, 0],
    rightHipRot: [30, -18, -10],
    rightKneeRot: [64, 0, 0],
    rightAnkleRot: [-24, 0, 0],
    tutuTiltX: 16,
    tutuTiltZ: -6,
    tutuRadius: 0.51,
    tutuDroop: 0.12,
    tutuFracture: 0,
    clawFactor: 0,
  },
  // 6: F#4 — Clawing Crouch (low predatory hunch, gnarled hooked wrists, shattered upward tulle)
  {
    id: 'clawing-crouch',
    keyIndex: 6,
    label: 'Clawing Crouch',
    kind: 'dissonant',
    pulledAnchors: ['leftWrist', 'rightWrist', 'chin'],
    normalizeToFloor: true,
    pelvisPos: [0, 0.58, -0.08],
    pelvisRot: [40, 22, -6],
    lumbarRot: [28, -10, 8],
    thoraxRot: [24, -14, -6],
    neckRot: [-26, 8, 12],
    headRot: [-24, 14, -10],
    leftShoulderRot: [-102, 22, 34],
    leftElbowRot: [-48, 0, -24],
    leftWristRot: [54, 0, 18],
    rightShoulderRot: [-88, -28, -42],
    rightElbowRot: [-62, 0, 32],
    rightWristRot: [62, 0, -22],
    leftHipRot: [-78, 22, 24],
    leftKneeRot: [96, 0, -12],
    leftAnkleRot: [-22, 0, 0],
    rightHipRot: [-68, -22, -26],
    rightKneeRot: [88, 0, 14],
    rightAnkleRot: [-18, 0, 0],
    tutuTiltX: -28,
    tutuTiltZ: 12,
    tutuRadius: 0.45,
    tutuDroop: -0.08,
    tutuFracture: 1.0,
    clawFactor: 1.0,
  },
  // 7: G4 — Grand Jeté (airborne split leap, yawed so it soars dramatically across X!)
  {
    id: 'grand-jete',
    keyIndex: 7,
    label: 'Grand Jeté',
    kind: 'harmonic',
    pulledAnchors: ['rightWrist', 'leftAnkle', 'rightAnkle'],
    normalizeToFloor: false,
    pelvisPos: [0, 1.18, 0],
    pelvisRot: [6, 74, 0],
    lumbarRot: [-10, -4, 0],
    thoraxRot: [-14, -8, 0],
    neckRot: [-8, 10, 0],
    headRot: [-10, 10, -4],
    leftShoulderRot: [68, 0, 26],
    leftElbowRot: [-16, 0, 0],
    leftWristRot: [-8, 0, 0],
    rightShoulderRot: [-136, -8, -16],
    rightElbowRot: [-14, 0, 0],
    rightWristRot: [-8, 0, 0],
    leftHipRot: [68, 0, 8],
    leftKneeRot: [10, 0, 0],
    leftAnkleRot: [22, 0, 0],
    rightHipRot: [-76, 0, -8],
    rightKneeRot: [6, 0, 0],
    rightAnkleRot: [24, 0, 0],
    tutuTiltX: -6,
    tutuTiltZ: 0,
    tutuRadius: 0.5,
    tutuDroop: 0.04,
    tutuFracture: 0,
    clawFactor: 0,
  },
  // 8: G#4 — Suspended Hang (hoisted grotesquely off floor by left wrist & right ankle, slack dangle)
  {
    id: 'suspended-hang',
    keyIndex: 8,
    label: 'Suspended Hang',
    kind: 'dissonant',
    pulledAnchors: ['leftWrist', 'rightAnkle'],
    normalizeToFloor: false,
    pelvisPos: [0.06, 1.04, 0],
    pelvisRot: [12, 16, 44],
    lumbarRot: [16, -8, -22],
    thoraxRot: [18, -14, -24],
    neckRot: [32, 16, -42],
    headRot: [30, 12, -26],
    leftShoulderRot: [-24, 10, 168],
    leftElbowRot: [-6, 0, 0],
    leftWristRot: [22, 0, 18],
    rightShoulderRot: [16, 0, -18],
    rightElbowRot: [-18, 0, 14],
    rightWristRot: [48, 0, -18],
    leftHipRot: [18, 6, 14],
    leftKneeRot: [36, 0, 0],
    leftAnkleRot: [26, 0, 16],
    rightHipRot: [-8, -12, -138],
    rightKneeRot: [24, 0, 0],
    rightAnkleRot: [-28, 0, -24],
    tutuTiltX: 12,
    tutuTiltZ: -28,
    tutuRadius: 0.42,
    tutuDroop: 0.14,
    tutuFracture: 0.92,
    clawFactor: 0.75,
  },
  // 9: A4 — Fifth Position (serene classical poise, crossed feet, softly rounded première arms)
  {
    id: 'fifth-position',
    keyIndex: 9,
    label: 'Fifth Position',
    kind: 'harmonic',
    pulledAnchors: ['leftWrist', 'rightWrist', 'leftAnkle'],
    normalizeToFloor: true,
    pelvisPos: [0, 0.96, 0],
    pelvisRot: [0, 14, 0],
    lumbarRot: [-2, -4, 0],
    thoraxRot: [-4, -8, 2],
    neckRot: [2, 12, -6],
    headRot: [2, 10, -5],
    leftShoulderRot: [-36, -12, 34],
    leftElbowRot: [-36, 0, -24],
    leftWristRot: [0, 0, -18],
    rightShoulderRot: [-36, 12, -34],
    rightElbowRot: [-36, 0, 24],
    rightWristRot: [0, 0, 18],
    leftHipRot: [-6, 36, -4],
    leftKneeRot: [2, 0, 0],
    leftAnkleRot: [4, 0, 0],
    rightHipRot: [6, -36, 4],
    rightKneeRot: [2, 0, 0],
    rightAnkleRot: [4, 0, 0],
    tutuTiltX: 0,
    tutuTiltZ: 0,
    tutuRadius: 0.49,
    tutuDroop: 0.09,
    tutuFracture: 0,
    clawFactor: 0,
  },
  // 10: A#4 — Torsion Fracture (violent spine twist, head cracked sideways, pinned broken arms)
  {
    id: 'torsion-fracture',
    keyIndex: 10,
    label: 'Torsion Fracture',
    kind: 'dissonant',
    pulledAnchors: ['chin', 'leftWrist', 'leftAnkle'],
    normalizeToFloor: true,
    pelvisPos: [-0.02, 0.9, 0],
    pelvisRot: [10, -44, -12],
    lumbarRot: [12, 54, 16],
    thoraxRot: [-14, 58, 18],
    neckRot: [-12, -36, -52],
    headRot: [-24, -22, -34],
    leftShoulderRot: [52, -24, 122],
    leftElbowRot: [-108, 0, 28],
    leftWristRot: [82, 0, 22],
    rightShoulderRot: [-42, 34, -26],
    rightElbowRot: [34, 0, -28],
    rightWristRot: [-68, 0, -26],
    leftHipRot: [-30, 18, 28],
    leftKneeRot: [46, 0, -18],
    leftAnkleRot: [16, 0, 20],
    rightHipRot: [16, -24, -12],
    rightKneeRot: [22, 0, 12],
    rightAnkleRot: [-12, 0, -14],
    tutuTiltX: -12,
    tutuTiltZ: -20,
    tutuRadius: 0.44,
    tutuDroop: 0.0,
    tutuFracture: 1.0,
    clawFactor: 0.92,
  },
  // 11: B4 — Attitude Derrière (sculpted high curved rear leg, lifted crown arm, gazing upward)
  {
    id: 'attitude-derriere',
    keyIndex: 11,
    label: 'Attitude Derrière',
    kind: 'harmonic',
    pulledAnchors: ['rightWrist', 'leftAnkle', 'chin'],
    normalizeToFloor: true,
    pelvisPos: [0, 0.97, 0],
    pelvisRot: [8, 66, -4],
    lumbarRot: [-10, -10, 4],
    thoraxRot: [-10, -14, 6],
    neckRot: [-14, -12, -6],
    headRot: [-12, -10, -6],
    leftShoulderRot: [-26, 8, 92],
    leftElbowRot: [-18, 0, -18],
    leftWristRot: [-6, 0, -10],
    rightShoulderRot: [-22, -10, -146],
    rightElbowRot: [-12, 0, 34],
    rightWristRot: [-8, 0, 18],
    leftHipRot: [0, 10, 2],
    leftKneeRot: [2, 0, 0],
    leftAnkleRot: [4, 0, 0],
    rightHipRot: [78, 12, -16],
    rightKneeRot: [86, 0, 0],
    rightAnkleRot: [22, 0, 0],
    tutuTiltX: -6,
    tutuTiltZ: 4,
    tutuRadius: 0.48,
    tutuDroop: 0.06,
    tutuFracture: 0,
    clawFactor: 0,
  },
];

// Per-particle static blueprint so particle i always stays tied to the same anatomical spot
interface ParticleBlueprint {
  seeds: Float32Array;
  weights: Float32Array;
  regions: Float32Array; // 0=body/limbs, 1=tutu, 2=head/bun/neck, 3=dust halo
  rimBias: Float32Array;
  u: Float32Array;
  v: Float32Array;
  j: Float32Array;
}

function createBlueprint(): ParticleBlueprint {
  const rng = mulberry32(20261230);
  const seeds = new Float32Array(PARTICLE_COUNT);
  const weights = new Float32Array(PARTICLE_COUNT);
  const regions = new Float32Array(PARTICLE_COUNT);
  const rimBias = new Float32Array(PARTICLE_COUNT);
  const u = new Float32Array(PARTICLE_COUNT);
  const v = new Float32Array(PARTICLE_COUNT);
  const j = new Float32Array(PARTICLE_COUNT);

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    seeds[i] = rng();
    u[i] = rng();
    v[i] = rng();
    j[i] = (rng() - 0.5) * 2;
    weights[i] = 0.65 + rng() * 0.55;
    rimBias[i] = 0.25;
    regions[i] = 0;
  }

  return { seeds, weights, regions, rimBias, u, v, j };
}

function writePoint(
  out: Float32Array,
  idx: number,
  vec: THREE.Vector3,
): void {
  const o = idx * 3;
  out[o] = vec.x;
  out[o + 1] = vec.y;
  out[o + 2] = vec.z;
}

function sampleSegmentTube(
  out: Float32Array,
  startIdx: number,
  count: number,
  bp: ParticleBlueprint,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusFn: (t: number, theta: number) => number,
  region: number,
  fillMeta: boolean,
  baseRim: number,
  ellipticalZ = 1.0,
  surfaceMist = 0.0045,
): number {
  const axis = b.clone().sub(a);
  const len = Math.max(axis.length(), 0.0001);
  const dir = axis.divideScalar(len);
  const ref =
    Math.abs(dir.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const right = new THREE.Vector3().crossVectors(ref, dir).normalize();
  const forward = new THREE.Vector3().crossVectors(dir, right).normalize();
  const tmp = new THREE.Vector3();

  for (let k = 0; k < count; k++) {
    const idx = startIdx + k;
    const t = bp.u[idx];
    const theta = bp.v[idx] * Math.PI * 2;
    const r = radiusFn(t, theta) + bp.j[idx] * surfaceMist;
    const cx = Math.cos(theta) * r;
    const cz = Math.sin(theta) * r * ellipticalZ;
    tmp
      .copy(a)
      .lerp(b, t)
      .addScaledVector(right, cx)
      .addScaledVector(forward, cz);
    writePoint(out, idx, tmp);
    if (fillMeta) {
      bp.regions[idx] = region;
      bp.rimBias[idx] = baseRim + Math.abs(Math.cos(theta)) * 0.35;
    }
  }
  return startIdx + count;
}

function samplePosePoints(
  spec: PoseSpec,
  bp: ParticleBlueprint,
  fillMeta: boolean,
): PosePointCloud {
  const sk = solveSkeleton(spec);
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const tmp = new THREE.Vector3();
  let cursor = 0;

  // 1. Head ovoid (slightly tapered toward delicate chin)
  for (let k = 0; k < COUNT_HEAD; k++) {
    const idx = cursor + k;
    const cosPhi = 1 - 2 * bp.u[idx];
    const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
    const theta = bp.v[idx] * Math.PI * 2;
    const chinTaper = cosPhi < 0 ? 1 + cosPhi * 0.24 : 1;
    const lx = sinPhi * Math.cos(theta) * 0.082 * chinTaper + bp.j[idx] * 0.003;
    const ly = cosPhi * 0.112 + 0.085;
    const lz = sinPhi * Math.sin(theta) * 0.094 * chinTaper + bp.j[idx] * 0.003;
    tmp.set(lx, ly, lz).applyQuaternion(sk.head.quat).add(sk.head.pos);
    writePoint(positions, idx, tmp);
    if (fillMeta) {
      bp.regions[idx] = 2;
      bp.rimBias[idx] = 0.55 + Math.abs(Math.cos(theta)) * 0.3;
      bp.weights[idx] = 0.8 + bp.seeds[idx] * 0.45;
    }
  }
  cursor += COUNT_HEAD;

  // 2. Chignon ballet bun (rear upper crown so silhouette reads unmistakably)
  for (let k = 0; k < COUNT_BUN; k++) {
    const idx = cursor + k;
    const cosPhi = 1 - 2 * bp.u[idx];
    const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
    const theta = bp.v[idx] * Math.PI * 2;
    const r = 0.044 + bp.j[idx] * 0.003;
    tmp
      .set(
        sinPhi * Math.cos(theta) * r,
        cosPhi * r + 0.145,
        sinPhi * Math.sin(theta) * r - 0.085,
      )
      .applyQuaternion(sk.head.quat)
      .add(sk.head.pos);
    writePoint(positions, idx, tmp);
    if (fillMeta) {
      bp.regions[idx] = 2;
      bp.rimBias[idx] = 0.65;
    }
  }
  cursor += COUNT_BUN;

  // 3. Slender neck
  cursor = sampleSegmentTube(
    positions,
    cursor,
    COUNT_NECK,
    bp,
    sk.neck.pos,
    sk.head.pos,
    (t) => THREE.MathUtils.lerp(0.046, 0.036, t),
    2,
    fillMeta,
    0.45,
    0.92,
  );

  // 4. Hourglass sculpted bodice / torso (pelvis -> waist -> bust -> collarbone)
  const lowerHalf = Math.floor(COUNT_TORSO * 0.44);
  cursor = sampleSegmentTube(
    positions,
    cursor,
    lowerHalf,
    bp,
    sk.pelvis.pos,
    sk.lumbar.pos,
    (t) => {
      // Hips tapering gracefully to narrow ballet waist
      return THREE.MathUtils.lerp(0.128, 0.082, Math.pow(t, 0.8));
    },
    0,
    fillMeta,
    0.48,
    0.72,
  );
  cursor = sampleSegmentTube(
    positions,
    cursor,
    COUNT_TORSO - lowerHalf,
    bp,
    sk.lumbar.pos,
    sk.neck.pos,
    (t, theta) => {
      // Waist expanding subtly through ribcage/bust to delicate collarbone
      const bust = Math.sin(Math.pow(t, 0.78) * Math.PI) * 0.026;
      const frontCurve = Math.max(0, Math.sin(theta)) * Math.exp(-Math.pow((t - 0.62) / 0.25, 2)) * 0.022;
      return THREE.MathUtils.lerp(0.082, 0.132, Math.sin(t * Math.PI * 0.55)) + bust + frontCurve;
    },
    0,
    fillMeta,
    0.52,
    0.66,
  );

  // 5. Layered pleated tutu (3 gossamer tiers biased toward the luminous rim!)
  const tutuQuat = sk.pelvis.quat
    .clone()
    .multiply(eulerToQuat([spec.tutuTiltX, 0, spec.tutuTiltZ]));
  const tutuOrigin = sk.pelvis.pos
    .clone()
    .add(new THREE.Vector3(0, 0.045, 0).applyQuaternion(sk.pelvis.quat));

  for (let layer = 0; layer < COUNT_TUTU_LAYERS.length; layer++) {
    const count = COUNT_TUTU_LAYERS[layer];
    const layerScale = layer === 0 ? 1.0 : layer === 1 ? 0.86 : 0.72;
    const layerYOffset = layer * 0.028;
    const pleats = 14 + layer * 4;

    for (let k = 0; k < count; k++) {
      const idx = cursor + k;
      // Bias strongly toward outer scalloped hem for spectral Additive rim glow
      const radialBias = Math.pow(bp.u[idx], 0.52);
      const theta = bp.v[idx] * Math.PI * 2;
      const scallop = Math.sin(theta * pleats + layer * 1.1) * 0.028;
      let r = THREE.MathUtils.lerp(0.095, spec.tutuRadius * layerScale, radialBias);
      let y =
        layerYOffset -
        radialBias * radialBias * spec.tutuDroop +
        Math.cos(theta * pleats + layer * 0.7) * 0.018 * radialBias;

      // Dissonant fractured / shredded tulle shear
      if (spec.tutuFracture > 0.01) {
        const saw = ((theta * 5 + layer * 1.7) % (Math.PI * 2)) / (Math.PI * 2);
        const jagged = (Math.abs(saw - 0.5) * 2 - 0.5) * 0.19 * spec.tutuFracture;
        const spike = Math.sin(theta * 9 + bp.seeds[idx] * 2.5) * 0.095 * spec.tutuFracture;
        r += jagged * radialBias;
        y += spike * radialBias;
      } else {
        r += scallop * radialBias;
      }

      tmp
        .set(
          Math.cos(theta) * r + bp.j[idx] * 0.005,
          y + bp.j[idx] * 0.006,
          Math.sin(theta) * r * 0.92 + bp.j[idx] * 0.005,
        )
        .applyQuaternion(tutuQuat)
        .add(tutuOrigin);

      writePoint(positions, idx, tmp);
      if (fillMeta) {
        bp.regions[idx] = 1;
        // Edge hem particles sparkle brightest
        bp.rimBias[idx] = 0.25 + radialBias * 0.75;
        bp.weights[idx] = 0.58 + radialBias * 0.62;
      }
    }
    cursor += count;
  }

  // 6. Bilateral arms & delicate tapering hands
  const arms: Array<[JointTransform, JointTransform, JointTransform, THREE.Vector3]> = [
    [sk.leftShoulder, sk.leftElbow, sk.leftWrist, sk.leftHandTip],
    [sk.rightShoulder, sk.rightElbow, sk.rightWrist, sk.rightHandTip],
  ];
  for (let sideIdx = 0; sideIdx < arms.length; sideIdx++) {
    const [shoulder, elbow, wrist, handTip] = arms[sideIdx];
    const clawOffset = spec.clawFactor > 0.01
      ? new THREE.Vector3(0, -0.02, 0.055 * spec.clawFactor).applyQuaternion(wrist.quat)
      : new THREE.Vector3();
    const effectiveHandTip = handTip.clone().add(clawOffset);

    cursor = sampleSegmentTube(
      positions,
      cursor,
      COUNT_UPPER_ARM,
      bp,
      shoulder.pos,
      elbow.pos,
      (t) => THREE.MathUtils.lerp(0.043, 0.033, t),
      0,
      fillMeta,
      0.52,
    );
    cursor = sampleSegmentTube(
      positions,
      cursor,
      COUNT_FOREARM,
      bp,
      elbow.pos,
      wrist.pos,
      (t) => THREE.MathUtils.lerp(0.032, 0.021, t),
      0,
      fillMeta,
      0.56,
    );
    cursor = sampleSegmentTube(
      positions,
      cursor,
      COUNT_HAND,
      bp,
      wrist.pos,
      effectiveHandTip,
      (t) => {
        const spread = spec.clawFactor > 0.01 ? 1 + t * spec.clawFactor * 0.65 : 1;
        return THREE.MathUtils.lerp(0.02, 0.006, t) * spread;
      },
      0,
      fillMeta,
      0.66,
      0.6,
    );
  }

  // 7. Bilateral sculpted legs & arched pointe feet
  const legs: Array<[JointTransform, JointTransform, JointTransform, THREE.Vector3]> = [
    [sk.leftHip, sk.leftKnee, sk.leftAnkle, sk.leftToeTip],
    [sk.rightHip, sk.rightKnee, sk.rightAnkle, sk.rightToeTip],
  ];
  for (let sideIdx = 0; sideIdx < legs.length; sideIdx++) {
    const [hip, knee, ankle, toeTip] = legs[sideIdx];
    cursor = sampleSegmentTube(
      positions,
      cursor,
      COUNT_THIGH,
      bp,
      hip.pos,
      knee.pos,
      (t) => THREE.MathUtils.lerp(0.072, 0.046, Math.pow(t, 0.85)),
      0,
      fillMeta,
      0.5,
      0.94,
    );
    cursor = sampleSegmentTube(
      positions,
      cursor,
      COUNT_CALF,
      bp,
      knee.pos,
      ankle.pos,
      (t) => {
        const calfMuscle = Math.sin(Math.pow(t, 0.68) * Math.PI) * 0.016;
        return THREE.MathUtils.lerp(0.044, 0.023, t) + calfMuscle;
      },
      0,
      fillMeta,
      0.54,
      0.96,
    );
    cursor = sampleSegmentTube(
      positions,
      cursor,
      COUNT_FOOT,
      bp,
      ankle.pos,
      toeTip,
      (t) => THREE.MathUtils.lerp(0.024, 0.011, t),
      0,
      fillMeta,
      0.64,
      0.78,
    );
  }

  // 8. Gossamer silver dust halo (orbits tutu hem, shoulders, wrists & ankles)
  const haloSources: Array<[THREE.Vector3, number]> = [
    [tutuOrigin, spec.tutuRadius * 1.05],
    [sk.thorax.pos, 0.22],
    [sk.leftWrist.pos, 0.14],
    [sk.rightWrist.pos, 0.14],
    [sk.leftAnkle.pos, 0.14],
    [sk.rightAnkle.pos, 0.14],
    [sk.head.pos, 0.18],
  ];
  for (let k = 0; k < COUNT_HALO; k++) {
    const idx = cursor + k;
    const srcIdx = k % haloSources.length;
    const [center, rad] = haloSources[srcIdx];
    const cosPhi = 1 - 2 * bp.u[idx];
    const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
    const theta = bp.v[idx] * Math.PI * 2;
    const dist = rad * (0.85 + bp.seeds[idx] * 0.55);
    tmp.set(
      center.x + sinPhi * Math.cos(theta) * dist,
      center.y + cosPhi * dist * (srcIdx === 0 ? 0.35 : 0.72),
      center.z + sinPhi * Math.sin(theta) * dist,
    );
    writePoint(positions, idx, tmp);
    if (fillMeta) {
      bp.regions[idx] = 3;
      bp.rimBias[idx] = 0.35;
      bp.weights[idx] = 0.38 + bp.seeds[idx] * 0.42;
    }
  }

  // Auto-normalize standing/crouching poses so the lowest point rests cleanly on y = 0 ballroom floor
  const anchors: Record<AnchorId, Vec3> = {
    leftWrist: [...sk.anchors.leftWrist],
    rightWrist: [...sk.anchors.rightWrist],
    chin: [...sk.anchors.chin],
    leftAnkle: [...sk.anchors.leftAnkle],
    rightAnkle: [...sk.anchors.rightAnkle],
  };

  if (spec.normalizeToFloor) {
    let minY = Infinity;
    for (let i = 0; i < PARTICLE_COUNT - COUNT_HALO; i++) {
      const y = positions[i * 3 + 1];
      if (y < minY) minY = y;
    }
    if (Number.isFinite(minY)) {
      const shiftY = -minY;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        positions[i * 3 + 1] += shiftY;
      }
      (Object.keys(anchors) as AnchorId[]).forEach((key) => {
        anchors[key][1] += shiftY;
      });
    }
  } else {
    // Keep airborne poses safely hovering above floor line
    const floorClearance = spec.id === 'grand-jete' ? 0.24 : 0.16;
    let minY = Infinity;
    for (let i = 0; i < PARTICLE_COUNT - COUNT_HALO; i++) {
      const y = positions[i * 3 + 1];
      if (y < minY) minY = y;
    }
    if (Number.isFinite(minY) && minY < floorClearance) {
      const shiftY = floorClearance - minY;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        positions[i * 3 + 1] += shiftY;
      }
      (Object.keys(anchors) as AnchorId[]).forEach((key) => {
        anchors[key][1] += shiftY;
      });
    }
  }

  return {
    id: spec.id,
    keyIndex: spec.keyIndex,
    label: spec.label,
    kind: spec.kind,
    positions,
    anchors,
    pulledAnchors: spec.pulledAnchors,
  };
}

function sampleIdleFloorMist(bp: ParticleBlueprint): PosePointCloud {
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const r = Math.pow(bp.u[i], 0.56);
    const theta = bp.v[i] * Math.PI * 2 + r * 1.4;
    const region = bp.regions[i];
    const rx = region === 1 ? 0.88 : region === 3 ? 1.04 : 0.72;
    const rz = region === 1 ? 0.56 : region === 3 ? 0.66 : 0.44;
    const ripple = Math.sin(theta * 3 + r * 5) * 0.015;
    const baseHeight =
      region === 3
        ? 0.025 + (1 - r) * 0.115
        : 0.008 + (1 - r * r) * 0.075;
    const y = Math.max(0.002, Math.min(0.16, baseHeight + ripple + bp.j[i] * 0.012));

    positions[i * 3] = Math.cos(theta) * r * rx;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(theta) * r * rz;
  }

  return {
    id: 'stillness',
    keyIndex: -1,
    label: 'Stillness',
    kind: 'idle',
    positions,
    anchors: {
      leftWrist: [0.34, 0.07, 0.12],
      rightWrist: [-0.34, 0.07, 0.12],
      chin: [0, 0.11, 0.04],
      leftAnkle: [0.18, 0.04, -0.08],
      rightAnkle: [-0.18, 0.04, -0.08],
    },
    pulledAnchors: [],
  };
}

let cachedBank: BallerinaPointCloudBank | null = null;

export function generateBallerinaPointCloudBank(): BallerinaPointCloudBank {
  if (cachedBank) return cachedBank;

  const bp = createBlueprint();
  // Ensure pose specs stay aligned with canonical PIANO_KEYS order
  const keyPoses: PosePointCloud[] = new Array(PIANO_KEYS.length);

  for (let i = 0; i < POSE_SPECS.length; i++) {
    const spec = POSE_SPECS[i];
    const pose = samplePosePoints(spec, bp, i === 0);
    keyPoses[spec.keyIndex] = pose;
  }

  const idlePose = sampleIdleFloorMist(bp);

  cachedBank = {
    particleCount: PARTICLE_COUNT,
    seeds: bp.seeds,
    weights: bp.weights,
    regions: bp.regions,
    rimBias: bp.rimBias,
    idlePose,
    keyPoses,
  };

  return cachedBank;
}

export const proceduralPointCloudSource: PointCloudSource = {
  loadBank: () => generateBallerinaPointCloudBank(),
};
