/**
 * Arresto Momentum — time freeze: ice crystals hang in the air, a clock face
 * turns, concentric ripples expand and the colour drains out of the frame.
 * @module fx/effects/arresto
 */
import * as THREE from 'three';
import { CELL } from '../textures.js';
import { MODE } from '../particles.js';
import { clamp, smoothstep, rand, TAU } from '../utils.js';
import { createSprite, createShaderPlane, disposeSprite, disposeMesh, placeSprite } from './common.js';

const CLOCK_FRAGMENT = `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uTime;
uniform float uProgress;
uniform float uOpacity;
varying vec2 vUv;

float segment(vec2 p, vec2 a, vec2 b, float w) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - w;
}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float fade = smoothstep(0.0, 0.12, uProgress) * (1.0 - smoothstep(0.65, 1.0, uProgress));

  float ring = smoothstep(0.018, 0.0, abs(r - 0.78));
  float ring2 = smoothstep(0.012, 0.0, abs(r - 0.7));
  float tickBand = smoothstep(0.62, 0.58, r) * smoothstep(0.48, 0.52, r);
  float tick = step(0.82, fract(ang / 6.2831853 * 12.0 + 0.5)) * tickBand;
  float tickLong = step(0.9, fract(ang / 6.2831853 * 4.0 + 0.5)) * tickBand;
  float rotation = uTime * 0.18;
  vec2 handMin = vec2(sin(rotation), cos(rotation)) * 0.42;
  vec2 handHour = vec2(sin(rotation * 0.083 + 1.7), cos(rotation * 0.083 + 1.7)) * 0.26;
  float minLine = smoothstep(0.012, 0.0, segment(p, vec2(0.0), handMin, 0.0));
  float hourLine = smoothstep(0.018, 0.0, segment(p, vec2(0.0), handHour, 0.0));
  float centre = smoothstep(0.035, 0.0, r);
  vec3 col = mix(uColorA, uColorB, smoothstep(0.2, 0.9, r));
  float a = (ring + ring2 * 0.7 + tick * 0.5 + tickLong + minLine * 0.9 + hourLine + centre * 1.4) * 0.5 * fade * uOpacity;
  if (a < 0.002) discard;
  gl_FragColor = vec4(col * a, 1.0);
}
`;

/**
 * @param {import('../context.js').FxContext} ctx
 * @param {{x:number,y:number}} origin
 * @returns {import('../context.js').FxEffect}
 */
export function createArresto(ctx, origin) {
  const { root, textures, particles, waves, grade } = ctx;
  const duration = ctx.spell.effect.duration;
  const ice = new THREE.Color(ctx.spell.color);
  const pale = new THREE.Color(ctx.spell.accent);
  const flashColor = new THREE.Color(0.8, 0.92, 1.0);
  const q = ctx.qualityScale;

  const field = particles.acquire();
  if (field) root.add(field.points);

  const clock = createShaderPlane(CLOCK_FRAGMENT, {
    uColorA: { value: ice.clone() },
    uColorB: { value: pale.clone() },
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uOpacity: { value: 0 },
  });
  clock.position.set(0, 0.02, 0);
  clock.scale.set(1.15, 1.15, 1);
  root.add(clock);

  const flash = createSprite(textures.glow, 0xcfe6ff, 0, { intensity: 2.6 });
  root.add(flash);

  const activeWaves = [];
  const spawnWave = (size, durationSec, delayStyle) => {
    const wave = waves.acquire();
    if (!wave) return;
    wave.reset({
      x: 0,
      y: 0.02,
      size,
      duration: durationSec,
      color: ice,
      thickness: 0.022,
      fill: 0.015,
      intensity: 0.55,
      style: delayStyle,
    });
    root.add(wave.mesh);
    activeWaves.push(wave);
  };

  if (field) {
    field.spawn({
      count: Math.round(240 * q),
      area: { x0: -ctx.viewport.width * 0.5, x1: ctx.viewport.width * 0.5, y0: -0.5, y1: 0.5 },
      lifeMin: 2.6,
      lifeMax: 4.2,
      sizeMin: 0.003,
      sizeMax: 0.01,
      sizeEnd: 1.1,
      alpha: 0.5,
      colorA: pale,
      colorB: ice,
      colorMix: 0.4,
      cellMin: CELL.DUST,
      cellMax: CELL.BOKEH,
      mode: MODE.HOVER,
      drag: 0.5,
      flicker: 0.2,
    });
    field.spawn({
      count: Math.round(60 * q),
      area: { x0: -ctx.viewport.width * 0.45, x1: ctx.viewport.width * 0.45, y0: -0.42, y1: 0.42 },
      lifeMin: 2.5,
      lifeMax: 4.0,
      sizeMin: 0.02,
      sizeMax: 0.055,
      sizeEnd: 0.9,
      alpha: 0.8,
      colorA: pale,
      colorB: ice,
      colorMix: 0.35,
      cell: CELL.ICE,
      mode: MODE.HOVER,
      drag: 0.2,
      spinMin: -0.25,
      spinMax: 0.25,
      flicker: 0.15,
    });
  }

  let freezeAge = 99;
  let waveTimer = 0;

  return {
    duration,
    update(elapsed, dt) {
      const p = clamp(elapsed / duration, 0, 1);
      const freeze = smoothstep(0.02, 0.14, p);
      const thaw = smoothstep(0.78, 1, p);
      const frozen = freeze * (1 - thaw);
      const env = smoothstep(0.01, 0.1, p) * (1 - smoothstep(0.82, 1, p));

      if (freezeAge === 99 && p > 0.1) {
        freezeAge = 0;
        ctx.shake(0.01, 0.5);
        spawnWave(1.7, 1.1, 0);
        spawnWave(2.4, 1.5, 1);
      }
      freezeAge += dt;
      waveTimer -= dt;
      if (waveTimer <= 0 && p < 0.8) {
        waveTimer = 0.75;
        spawnWave(rand(0.6, 1.1), 1.8, 1);
      }

      const uniforms = clock.material.uniforms;
      uniforms.uTime.value = elapsed;
      uniforms.uProgress.value = Math.min(1, p * 1.2);
      uniforms.uOpacity.value = 0.85 * env;
      clock.scale.set(1.15 * (0.9 + 0.1 * freeze), 1.15 * (0.9 + 0.1 * freeze), 1);

      placeSprite(flash, 0, 0.02, 1.8 * (0.4 + 0.6 * freeze), Math.max(0, 1 - freezeAge / 0.5) * 0.5);

      if (field) field.update(dt);
      for (let i = activeWaves.length - 1; i >= 0; i--) {
        if (!activeWaves[i].update(dt)) {
          waves.release(activeWaves[i]);
          activeWaves.splice(i, 1);
        }
      }

      grade.raiseDesat(0.68 * frozen);
      grade.addTint(ice, 0.02 + 0.09 * frozen);
      grade.raiseVignette(0.42 + 0.2 * frozen);
      grade.raiseBloom(0.15 + 0.2 * frozen);
      grade.raiseAberration(0.4 * Math.max(0, 1 - freezeAge / 0.6));
      if (freezeAge < 0.4) {
        grade.addFlash(flashColor, (1 - freezeAge / 0.4) * 0.55);
      }
    },
    dispose() {
      for (const wave of activeWaves) waves.release(wave);
      activeWaves.length = 0;
      if (field) particles.release(field);
      disposeMesh(clock);
      disposeSprite(flash);
    },
  };
}
