# YourMuse — Marionette Solo

A mobile-first, pure monochrome WebGL interactive art piece inspired by Toshio Iwai’s *Piano — As Image Media*.

Playing the stark 12-key keyboard operates a luminous 18,000-particle holographic ballerina inside a pitch-black ballroom void (`#050505`):

- **7 White Keys (Harmonic):** Resonant glass celesta, harp harmonics, and bowed-glass sustain guide particles along smooth 3D curl-noise arcs into poised classical ballet poses (*Arabesque*, *High Relevé*, *Port de Bras*, *Révérence*, *Grand Jeté*, *Fifth Position*, *Attitude Derrière*).
- **5 Black Keys (Dissonant):** Brittle wood cracks, tritone bell clashes, sub-thuds, warped music-box bends, and bowed-metal scrapes snap the cloud (`0–80ms`) into harrowing broken-marionette contortions with a damped camera micro-jolt.
- **Polyphony:** Holding harmonic and dissonant keys together tugs the figure visibly between grace and fracture with trembling jitter.
- **Idle:** Releasing all keys lets gravity pull the particles softly into drifting silver mist along the ballroom floor.

## Controls

- **Mobile / Touch:** Multi-touch chords and deliberate glissando across the bottom keyboard. Static full-bleed hitboxes sit invisibly across the negative space with a `-8px` upward thumb offset, pinpoint crosshair reticle, `7px` anti-mush hysteresis, and `10–15ms` mechanical micro-click transients.
- **Desktop Keyboard:** `A, W, S, E, D, F, T, G, Y, H, U, J` (`C4` through `B4`).

## Architecture

- `src/engine/ballerinaPointCloud.ts` — Decoupled 18,000-particle procedural pose generator + 3D joint anchors (`leftWrist`, `rightWrist`, `chin`, `leftAnkle`, `rightAnkle`). Implement `PointCloudSource` to drop in future photo + depth-map point clouds without altering shaders.
- `src/shaders/ballerinaShaders.ts` — Custom additive-blended GLSL shaders with analytic divergence-free 3D curl noise, smooth vs. violent morph curves, shatter impulses, and polyphonic tug-of-war.
- `src/components/BallroomStage.tsx` — Three.js renderer, `1px` arched proscenium, dynamically aligned `y = 0` floor horizon, and full-viewport zero-render SVG marionette strings.
- `src/engine/keyboardHitTest.ts` & `src/components/PianoKeyboard.tsx` — Static full-bleed hitbox geometry, hysteresis state machine, and delicate monochrome key visuals.
- `src/engine/audioEngine.ts` — Custom 12-key Tone.js synthesizer with distinct harmonic and dissonant buses plus dry mechanical micro-clicks.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```
