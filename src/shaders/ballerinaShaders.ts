import * as THREE from 'three';

export interface BallerinaUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uMorph: THREE.IUniform<number>;
  uMode: THREE.IUniform<number>; // 0 = harmonic, 1 = dissonant, 2 = idle gravity fall
  uDissonance: THREE.IUniform<number>;
  uShatter: THREE.IUniform<number>;
  uConflict: THREE.IUniform<number>;
  uIdle: THREE.IUniform<number>;
  uPixelRatio: THREE.IUniform<number>;
  uPointScale: THREE.IUniform<number>;
}

const VERTEX_SHADER = /* glsl */ `
precision highp float;

attribute vec3 aTargetPos;
attribute vec3 aConflictPos;
attribute vec4 aMeta; // x=seed, y=weight, z=region (0=body,1=tutu,2=head,3=halo), w=rimBias

uniform float uTime;
uniform float uMorph;
uniform float uMode;
uniform float uDissonance;
uniform float uShatter;
uniform float uConflict;
uniform float uIdle;
uniform float uPixelRatio;
uniform float uPointScale;

// Strictly 2 varyings for broad mobile WebGL reliability
varying float vAlpha;
varying float vSparkle;

vec3 curlNoise(vec3 p, float t) {
  float dPz_dy = -0.85 * sin(p.y * 1.7 + t * 0.45);
  float dPy_dz =  cos(p.z + t * 0.30);
  float dPx_dz = -0.85 * sin(p.z * 1.7 - t * 0.60);
  float dPz_dx =  cos(p.x - t * 0.35);
  float dPy_dx = -0.85 * sin(p.x * 1.7 + t * 0.50);
  float dPx_dy =  cos(p.y + t * 0.40);
  return vec3(dPz_dy - dPy_dz, dPx_dz - dPz_dx, dPy_dx - dPx_dy);
}

void main() {
  float seed = aMeta.x;
  float weight = aMeta.y;
  float region = aMeta.z;
  float rimBias = aMeta.w;

  // Resolve target position: during mixed polyphony (pretty + bad), tug violently between both poses
  vec3 target = aTargetPos;
  float tugWave = 0.0;
  if (uConflict > 0.005) {
    float wave = 0.5 + 0.44 * sin(uTime * 11.5 + seed * 23.0 + aTargetPos.y * 4.8);
    float regionPull = region > 0.5 && region < 1.5 ? 0.14 : 0.0;
    float mixFactor = clamp(wave + regionPull, 0.0, 1.0) * uConflict;
    target = mix(aTargetPos, aConflictPos, mixFactor);
    tugWave = abs(sin(uTime * 18.0 + seed * 41.0)) * uConflict;
  }

  vec3 pos;
  float flash = 0.0;

  if (uMode < 0.5) {
    // Harmonic glide: staggered silky 3D curl-noise arcs with trailing dust halo
    float lag = seed * 0.22 + (region > 2.5 ? 0.18 : (region > 0.5 && region < 1.5 ? 0.06 : 0.0));
    float pMorph = clamp((uMorph - lag) / max(0.001, 1.0 - lag), 0.0, 1.0);
    float eased = 1.0 - pow(1.0 - pMorph, 3.0);
    vec3 basePos = mix(position, target, eased);
    float arc = sin(pMorph * 3.14159265);
    vec3 flow = curlNoise(basePos * 1.45 + vec3(seed * 3.1), uTime * 0.9);
    float amp = (region > 2.5 ? 0.30 : (region > 0.5 && region < 1.5 ? 0.18 : 0.13)) * arc;
    pos = basePos + flow * amp;
    // Slight upward buoyancy on tutu & halo dust during the sweep
    pos.y += arc * (region > 2.5 ? 0.11 : 0.045) * (0.4 + seed * 0.6);
  } else if (uMode < 1.5) {
    // Dissonant snap: razor-fast violent break (0-80ms) with high-frequency curl shatter
    float lag = seed * 0.08;
    float pMorph = clamp((uMorph - lag) / max(0.001, 1.0 - lag), 0.0, 1.0);
    float snap = 1.0 - pow(1.0 - pMorph, 5.0);
    vec3 basePos = mix(position, target, snap);
    vec3 shatterFlow = curlNoise(basePos * 4.8 + vec3(seed * 11.7), uTime * 4.2);
    float spike = uShatter * (0.34 + 0.18 * (region > 0.5 && region < 1.5 ? 1.0 : 0.5));
    pos = basePos + shatterFlow * spike * (0.45 + seed * 0.85);
    flash = uShatter * 0.45;
  } else {
    // Idle release: staggered gravity cascade settling into drifting floor mist
    float lag = seed * 0.34 + (1.0 - clamp(position.y / 2.0, 0.0, 1.0)) * 0.12;
    float pMorph = clamp((uMorph - lag) / max(0.001, 1.0 - lag), 0.0, 1.0);
    float fallEase = pMorph * pMorph * (3.0 - 2.0 * pMorph);
    vec3 basePos = mix(position, target, fallEase);
    float mid = sin(pMorph * 3.14159265);
    vec3 drift = curlNoise(basePos * 1.1 + vec3(seed * 5.3), uTime * 0.35);
    pos = basePos + vec3(drift.x * 0.22, drift.y * 0.06, drift.z * 0.18) * mid;
    pos.y = max(0.002, pos.y);
  }

  // Sustained trembling jitter on dissonant keys or mixed pretty+bad polyphony
  float tremorAmp = uDissonance * 0.011 + tugWave * 0.024 + uShatter * 0.022;
  if (tremorAmp > 0.0005) {
    vec3 tremor = vec3(
      sin(uTime * 61.0 + seed * 97.3 + pos.y * 13.0),
      cos(uTime * 57.0 + seed * 73.1 + pos.x * 11.0),
      sin(uTime * 53.0 + seed * 43.9 + pos.z * 9.0)
    );
    pos += tremor * tremorAmp * (region > 2.5 ? 1.7 : 1.0);
  }

  // Graceful breathing & silver halo shimmer when poised
  float poise = (1.0 - uIdle) * (1.0 - uDissonance * 0.8);
  if (region > 2.5) {
    pos += vec3(
      sin(uTime * 0.72 + seed * 31.4) * 0.028,
      cos(uTime * 0.54 + seed * 19.7) * 0.026,
      sin(uTime * 0.63 + seed * 47.1) * 0.022
    ) * (0.5 + poise * 0.7);
  } else if (poise > 0.02) {
    float breath = sin(uTime * 1.55) * 0.0055 * smoothstep(0.6, 1.5, pos.y);
    pos.y += breath * poise;
  }

  // Soft swirling floor mist drift when idle
  if (uIdle > 0.01) {
    float mistAngle = uTime * 0.09 + seed * 6.28318;
    pos.x += cos(mistAngle) * 0.024 * uIdle;
    pos.z += sin(mistAngle) * 0.018 * uIdle;
    pos.y = max(0.002, pos.y + sin(uTime * 0.65 + seed * 29.0) * 0.012 * uIdle);
  }

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  float depthDist = max(-mvPosition.z, 0.85);
  float baseSize = mix(1.75, 3.15, weight * 0.72 + rimBias * 0.28);
  if (region > 2.5) {
    baseSize *= 0.78;
  } else if (region > 0.5 && region < 1.5) {
    baseSize *= 0.92 + rimBias * 0.14;
  }
  baseSize *= 1.0 + uShatter * 0.32 + tugWave * 0.18;

  gl_PointSize = clamp(
    baseSize * uPixelRatio * uPointScale * (4.15 / depthDist),
    1.1,
    13.5
  );

  float sparkle = 0.78 + 0.22 * sin(uTime * (1.8 + seed * 3.4) + seed * 62.83);
  float idleDim = mix(1.0, 0.54, uIdle);
  float regionAlpha = region > 2.5 ? 0.42 : (region > 0.5 && region < 1.5 ? 0.66 : 0.76);
  float rimLift = 0.72 + rimBias * 0.58;

  vSparkle = sparkle + flash;
  vAlpha = clamp(regionAlpha * rimLift * weight * sparkle * idleDim * 0.34 + flash * 0.16, 0.05, 0.72);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying float vAlpha;
varying float vSparkle;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float r2 = dot(uv, uv);
  if (r2 > 0.25) discard;

  // Crisp bright pinpoint core wrapped in a misty silver halo
  float core = exp(-r2 * 34.0) * 0.95;
  float halo = exp(-r2 * 9.0) * 0.36;
  float falloff = core + halo;

  // Pure luminous warm silver-white (#F5F4F0)
  vec3 silver = vec3(0.961, 0.957, 0.941);
  float alpha = falloff * vAlpha;

  gl_FragColor = vec4(silver * (0.95 + vSparkle * 0.12), alpha);
}
`;

export function createBallerinaMaterial(
  pixelRatio: number,
  pointScale = 1.0,
): THREE.ShaderMaterial {
  const uniforms: BallerinaUniforms = {
    uTime: { value: 0 },
    uMorph: { value: 1 },
    uMode: { value: 2 },
    uDissonance: { value: 0 },
    uShatter: { value: 0 },
    uConflict: { value: 0 },
    uIdle: { value: 1 },
    uPixelRatio: { value: pixelRatio },
    uPointScale: { value: pointScale },
  };

  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
