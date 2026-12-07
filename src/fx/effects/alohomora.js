/**
 * Alohomora — glowing keyhole seal, expanding gold rings, bolt light burst and
 * orbiting key sparks.
 * @module fx/effects/alohomora
 */
import * as THREE from 'three';
import { CELL } from '../textures.js';
import { MODE } from '../particles.js';
import { clamp, smoothstep, rand } from '../utils.js';
import { createSprite, createShaderPlane, disposeSprite, disposeMesh, placeSprite } from './common.js';

const KEYHOLE_FRAGMENT = `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uTime;
uniform float uProgress;
uniform float uOpacity;
varying vec2 vUv;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float fade = smoothstep(0.0, 0.12, uProgress) * (1.0 - smoothstep(0.7, 1.0, uProgress));
  float open = smoothstep(0.1, 0.42, uProgress);

  float ring = smoothstep(0.026, 0.0, abs(r - 0.72));
  float ring2 = smoothstep(0.016, 0.0, abs(r - 0.56));
  float ticks = 0.0;
  float ang = atan(p.y, p.x);
  float angN = ang / 6.2831853 + 0.5;
  float tickBand = smoothstep(0.055, 0.025, abs(r - 0.645));
  float dash = step(0.52, fract(angN * 24.0 + uTime * 0.12));
  ticks = tickBand * dash * 0.8;

  vec2 kp = p - vec2(0.0, 0.14);
  float head = smoothstep(0.18, 0.15, length(kp));
  float slotMask = step(p.y, 0.06) * step(-0.34, p.y) * smoothstep(0.12, 0.045, abs(p.x) + (0.06 - p.y) * 0.09);
  float key = max(head, slotMask);

  float rays = pow(max(0.0, sin(ang * 12.0 + uTime * 0.7)), 8.0) * smoothstep(0.9, 0.35, r) * 0.14;
  float glow = exp(-r * r * 9.0) * 0.22;
  vec3 col = mix(uColorA, uColorB, smoothstep(0.2, 0.8, key + ring * 0.5));
  float a = (ring * 1.1 + ring2 * 0.8 + ticks + key * (0.9 + open * 0.8) + rays + glow) * uOpacity * fade;
  a *= open * 0.6 + 0.4;
  if (a < 0.002) discard;
  gl_FragColor = vec4(col * a, 1.0);
}
`;

/**
 * @param {import('../context.js').FxContext} ctx
 * @param {{x:number,y:number}} origin
 * @returns {import('../context.js').FxEffect}
 */
export function createAlohomora(ctx, origin) {
  const { root, textures, particles, waves, grade } = ctx;
  const duration = ctx.spell.effect.duration;
  const start = ctx.toWorld(origin.x, origin.y);
  const gold = new THREE.Color(ctx.spell.color);
  const pale = new THREE.Color(ctx.spell.accent);
  const white = new THREE.Color(0xffffff);
  const q = ctx.qualityScale;

  const field = particles.acquire();
  if (field) root.add(field.points);

  const keyhole = createShaderPlane(KEYHOLE_FRAGMENT, {
    uColorA: { value: gold.clone() },
    uColorB: { value: pale.clone() },
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uOpacity: { value: 0 },
  });
  keyhole.position.set(start.x, start.y, 0);
  keyhole.scale.set(0.9, 0.9, 1);
  root.add(keyhole);

  const boltL = createSprite(textures.glow, ctx.spell.accent, 0, { intensity: 2.4 });
  const boltR = createSprite(textures.glow, ctx.spell.accent, 0, { intensity: 2.4 });
  const flash = createSprite(textures.glow, ctx.spell.color, 0, { intensity: 1.6 });
  root.add(boltL, boltR, flash);

  const activeWaves = [];
  const spawnWave = (size, durationSec, intensity, style, dx, dy) => {
    const wave = waves.acquire();
    if (!wave) return;
    wave.reset({
      x: start.x + dx,
      y: start.y + dy,
      size,
      duration: durationSec,
      color: gold,
      thickness: 0.03,
      fill: 0.02,
      intensity,
      style,
    });
    root.add(wave.mesh);
    activeWaves.push(wave);
  };

  const orbitCfg = {
    count: 1,
    centerX: start.x,
    centerY: start.y,
    orbitRadius: 0.3,
    orbitGrowth: -0.13,
    orbitSpeed: 2.2,
    lifeMin: 1.0,
    lifeMax: 1.6,
    sizeMin: 0.005,
    sizeMax: 0.014,
    sizeEnd: 0.25,
    alpha: 0.95,
    colorA: pale,
    colorB: gold,
    cellMin: CELL.SPARK,
    cellMax: CELL.STAR,
    mode: MODE.ORBIT,
    flicker: 0.4,
    spinMin: -3,
    spinMax: 3,
  };
  const burstCfg = {
    count: 1,
    x: start.x,
    y: start.y,
    radius: 0.04,
    speedMin: 0.3,
    speedMax: 1.1,
    lifeMin: 0.5,
    lifeMax: 1.1,
    sizeMin: 0.004,
    sizeMax: 0.013,
    sizeEnd: 0.15,
    alpha: 0.95,
    colorA: gold,
    colorB: pale,
    cellMin: CELL.SPARK,
    cellMax: CELL.DIAMOND,
    mode: MODE.FREE,
    angle: -Math.PI / 2,
    angleSpread: Math.PI,
    gravity: 0.15,
    drag: 1.2,
    flicker: 0.4,
  };

  let burstDone = false;
  let orbitAcc = 0;
  let flashAge = 99;
  let ringTimer = 0;

  return {
    duration,
    update(elapsed, dt) {
      const p = clamp(elapsed / duration, 0, 1);
      const rise = smoothstep(0.02, 0.16, p);
      const fade = 1 - smoothstep(0.7, 1, p);
      const env = rise * fade;
      const unlock = smoothstep(0.14, 0.24, p);
      const impact = smoothstep(0.2, 0.26, p) * (1 - smoothstep(0.3, 0.55, p));

      const uniforms = keyhole.material.uniforms;
      uniforms.uTime.value = elapsed;
      uniforms.uProgress.value = p * 0.95 + 0.05;
      uniforms.uOpacity.value = 0.5 + 0.5 * env;
      keyhole.rotation.z = Math.sin(elapsed * 0.4) * 0.06;
      const scale = 0.9 * (0.85 + 0.15 * rise) * (1 + 0.06 * impact);
      keyhole.scale.set(scale, scale, 1);

      if (!burstDone && p > 0.21) {
        burstDone = true;
        flashAge = 0;
        ctx.shake(0.008, 0.4);
        if (field) {
          burstCfg.count = Math.round(150 * q);
          field.spawn(burstCfg);
        }
        spawnWave(0.9, 0.7, 1.2, 0, 0, 0);
        spawnWave(1.4, 1.0, 0.7, 0, 0, 0);
      }
      flashAge += dt;

      ringTimer -= dt;
      if (ringTimer <= 0 && p < 0.75) {
        ringTimer = 0.5;
        spawnWave(rand(0.35, 0.6), 1.2, 0.45, 1, rand(-0.04, 0.04), rand(-0.04, 0.04));
      }

      placeSprite(flash, start.x, start.y, 0.28 + 0.3 * impact, impact * 0.55);
      flash.material.rotation += dt * 1.4;
      const boltReach = 0.12 + 0.55 * impact;
      placeSprite(boltL, start.x - boltReach, start.y, 0.05, impact);
      boltL.scale.set(boltReach * 1.6, 0.03, 1);
      placeSprite(boltR, start.x + boltReach, start.y, 0.05, impact);
      boltR.scale.set(boltReach * 1.6, 0.03, 1);

      if (field) {
        orbitAcc += dt * 55 * q * env;
        const n = Math.floor(orbitAcc);
        if (n > 0) {
          orbitAcc -= n;
          orbitCfg.count = Math.min(n, 8);
          field.spawn(orbitCfg);
        }
        field.update(dt);
      }

      for (let i = activeWaves.length - 1; i >= 0; i--) {
        if (!activeWaves[i].update(dt)) {
          waves.release(activeWaves[i]);
          activeWaves.splice(i, 1);
        }
      }

      grade.addTint(gold, 0.025 + 0.12 * env);
      grade.raiseBloom(0.1 + 0.2 * env + 0.15 * impact);
      grade.raiseAberration(0.25 * impact);
      if (flashAge < 0.35) {
        grade.addFlash(white, (1 - flashAge / 0.35) * 0.08);
        grade.addFlash(gold, (1 - flashAge / 0.35) * 0.12);
      }
    },
    dispose() {
      for (const wave of activeWaves) waves.release(wave);
      activeWaves.length = 0;
      if (field) particles.release(field);
      disposeMesh(keyhole);
      disposeSprite(boltL);
      disposeSprite(boltR);
      disposeSprite(flash);
    },
  };
}