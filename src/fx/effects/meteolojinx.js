/**
 * Meteolojinx — storm clouds gather, procedural lightning strikes, rain curtain,
 * screen darkening and thunder flashes.
 * @module fx/effects/meteolojinx
 */
import * as THREE from 'three';
import { CELL } from '../textures.js';
import { MODE } from '../particles.js';
import { clamp, smoothstep, rand } from '../utils.js';
import { createSprite, disposeSprite, placeSprite } from './common.js';
import { LightningBolt } from '../lightning.js';

/**
 * @param {import('../context.js').FxContext} ctx
 * @param {{x:number,y:number}} origin
 * @returns {import('../context.js').FxEffect}
 */
export function createMeteolojinx(ctx, origin) {
  const { root, textures, particles, ribbons, waves, grade } = ctx;
  const duration = ctx.spell.effect.duration;
  const storm = new THREE.Color(ctx.spell.color);
  const pale = new THREE.Color(ctx.spell.accent);
  const dark = new THREE.Color(0x1a2438);
  const flashColor = new THREE.Color(0.72, 0.86, 1.0);
  const q = ctx.qualityScale;
  const halfWidth = ctx.viewport.width * 0.5;

  const field = particles.acquire();
  if (field) root.add(field.points);

  const clouds = [];
  const cloudCount = 9;
  for (let i = 0; i < cloudCount; i++) {
    const sprite = createSprite(textures.cloud, 0x2b3a55, 0, {
      intensity: 0.6,
      blending: THREE.NormalBlending,
    });
    const x = -ctx.viewport.width * 0.5 + (i / (cloudCount - 1)) * ctx.viewport.width + rand(-0.08, 0.08);
    const y = rand(0.2, 0.42);
    const scale = rand(0.42, 0.72);
    sprite.position.set(x, y, 0);
    sprite.scale.set(scale, scale * 0.7, 1);
    root.add(sprite);
    clouds.push({ sprite, x, y, drift: rand(0.006, 0.02) * (i % 2 === 0 ? 1 : -1), base: scale });
  }

  const bolts = [];
  for (let i = 0; i < 2; i++) {
    const bolt = new LightningBolt(ribbons);
    bolt.addTo(root);
    bolts.push(bolt);
  }
  const strikeTimes = [0.2, 0.4, 0.63, 0.8];
  let strikeIndex = 0;
  let boltIndex = 0;
  let flashAge = 99;
  let rumbleTimer = 0;

  const activeWaves = [];
  const spawnSplash = (x) => {
    const wave = waves.acquire();
    if (!wave) return;
    wave.reset({
      x,
      y: -0.44,
      size: rand(0.16, 0.3),
      duration: 0.7,
      color: storm,
      thickness: 0.05,
      fill: 0.05,
      intensity: 0.5,
      style: 1,
    });
    root.add(wave.mesh);
    activeWaves.push(wave);
  };

  const rainCfg = {
    count: 1,
    area: { x0: -halfWidth, x1: halfWidth, y0: 0.42, y1: 0.58 },
    angle: -Math.PI / 2,
    angleSpread: 0.02,
    speedMin: 2.0,
    speedMax: 3.2,
    lifeMin: 0.42,
    lifeMax: 0.72,
    sizeMin: 0.03,
    sizeMax: 0.05,
    sizeEnd: 1,
    alpha: 0.3,
    colorA: pale,
    colorB: storm,
    cell: CELL.RAIN,
    mode: MODE.RAIN,
    windX: -0.35,
  };
  const mistCfg = {
    count: 1,
    area: { x0: -halfWidth, x1: halfWidth, y0: -0.1, y1: 0.35 },
    lifeMin: 1.4,
    lifeMax: 2.6,
    sizeMin: 0.004,
    sizeMax: 0.012,
    sizeEnd: 1.4,
    alpha: 0.25,
    colorA: storm,
    colorB: dark,
    cellMin: CELL.SMOKE,
    cellMax: CELL.DUST,
    mode: MODE.HOVER,
    drag: 0.4,
  };

  let rainAcc = 0;
  let mistAcc = 0;
  let splashTimer = 0;

  return {
    duration,
    update(elapsed, dt) {
      const p = clamp(elapsed / duration, 0, 1);
      const gather = smoothstep(0.02, 0.24, p);
      const fade = 1 - smoothstep(0.78, 1, p);
      const env = gather * fade;
      const stormy = smoothstep(0.16, 0.3, p) * (1 - smoothstep(0.72, 0.92, p));

      for (const cloud of clouds) {
        cloud.sprite.position.x = cloud.x + Math.sin(elapsed * 0.35 + cloud.drift * 30) * 0.02;
        const scale = cloud.base * (0.75 + 0.25 * gather);
        cloud.sprite.scale.set(scale, scale * 0.7, 1);
        cloud.sprite.material.opacity = 0.48 * env;
      }

      if (strikeIndex < strikeTimes.length && p > strikeTimes[strikeIndex]) {
        strikeIndex++;
        const bolt = bolts[boltIndex % bolts.length];
        boltIndex++;
        if (bolt) {
          const sx = rand(-halfWidth * 0.7, halfWidth * 0.7);
          const ex = sx + rand(-0.22, 0.22);
          bolt.strike(sx, rand(0.28, 0.4), ex, -0.45, rand(0.16, 0.26));
          flashAge = 0;
          ctx.shake(0.022, 0.45);
        }
      }
      flashAge += dt;
      for (const bolt of bolts) bolt.update(dt);

      rumbleTimer -= dt;
      if (stormy > 0.2 && rumbleTimer <= 0) {
        rumbleTimer = rand(0.25, 0.55);
        ctx.shake(0.003, 0.18);
      }

      if (field) {
        rainAcc += dt * (620 * q * stormy + 120 * env);
        const n = Math.floor(rainAcc);
        if (n > 0) {
          rainAcc -= n;
          rainCfg.count = Math.min(n, 70);
          field.spawn(rainCfg);
        }
        mistAcc += dt * 24 * q * env;
        const m = Math.floor(mistAcc);
        if (m > 0) {
          mistAcc -= m;
          mistCfg.count = Math.min(m, 4);
          field.spawn(mistCfg);
        }
        field.update(dt);
      }

      splashTimer -= dt;
      if (stormy > 0.3 && splashTimer <= 0) {
        splashTimer = rand(0.16, 0.4);
        spawnSplash(rand(-halfWidth, halfWidth));
      }
      for (let i = activeWaves.length - 1; i >= 0; i--) {
        if (!activeWaves[i].update(dt)) {
          waves.release(activeWaves[i]);
          activeWaves.splice(i, 1);
        }
      }

      grade.raiseDarken(0.5 * env);
      grade.addTint(storm, 0.02 + 0.09 * env);
      grade.raiseVignette(0.55);
      grade.raiseBloom(0.15 + 0.3 * stormy);
      if (flashAge < 0.32) {
        const f = 1 - flashAge / 0.32;
        grade.addFlash(flashColor, f * 0.9);
        grade.raiseAberration(0.5 * f);
      }
    },
    dispose() {
      for (const cloud of clouds) disposeSprite(cloud.sprite);
      for (const bolt of bolts) bolt.dispose(ribbons);
      for (const wave of activeWaves) waves.release(wave);
      activeWaves.length = 0;
      if (field) particles.release(field);
    },
  };
}
