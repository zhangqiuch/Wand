/**
 * Lumos — warm orb, volumetric rays, lit dust. 起势：点燃 -> 光球升起 -> 尘埃发亮消散。
 * @module fx/effects/lumos
 */
import * as THREE from 'three';
import { CELL } from '../textures.js';
import { MODE } from '../particles.js';
import { clamp, smoothstep, easeOutCubic } from '../utils.js';
import { createSprite, disposeSprite, placeSprite } from './common.js';

/**
 * @param {import('../context.js').FxContext} ctx
 * @param {{x:number,y:number}} origin
 * @returns {import('../context.js').FxEffect}
 */
export function createLumos(ctx, origin) {
  const { root, textures, particles, waves, grade } = ctx;
  const duration = ctx.spell.effect.duration;
  const start = ctx.toWorld(origin.x, origin.y);
  const warm = new THREE.Color(ctx.spell.color);
  const accent = new THREE.Color(ctx.spell.accent);
  const q = ctx.qualityScale;

  const field = particles.acquire();
  if (field) root.add(field.points);

  const halo = createSprite(textures.glow, ctx.spell.color, 0, { intensity: 1.25 });
  const rays = createSprite(textures.beam, ctx.spell.accent, 0, { intensity: 0.9 });
  const core = createSprite(textures.glow, 0xffffff, 0, { intensity: 2.0 });
  root.add(halo, rays, core);

  if (field) {
    field.spawn({
      count: Math.round(280 * q),
      area: { x0: -ctx.viewport.width * 0.5, x1: ctx.viewport.width * 0.5, y0: -0.5, y1: 0.5 },
      lifeMin: 2.2,
      lifeMax: 3.4,
      sizeMin: 0.003,
      sizeMax: 0.01,
      sizeEnd: 1.4,
      alpha: 0.5,
      colorA: warm,
      colorB: accent,
      colorMix: 0.35,
      cellMin: CELL.DUST,
      cellMax: CELL.GLOW,
      mode: MODE.RISE,
      buoyancy: 0.012,
      drag: 0.5,
      wobbleAmp: 0.006,
      flicker: 0.35,
    });
  }

  const sparkCfg = {
    count: 1,
    x: start.x,
    y: start.y,
    radius: 0.02,
    speedMin: 0.08,
    speedMax: 0.26,
    lifeMin: 0.5,
    lifeMax: 1.2,
    sizeMin: 0.004,
    sizeMax: 0.012,
    sizeEnd: 0.15,
    alpha: 0.85,
    colorA: accent,
    colorB: warm,
    cellMin: CELL.SPARK,
    cellMax: CELL.GLOW,
    mode: MODE.FREE,
    gravity: -0.03,
    drag: 2.2,
    spinMin: -2,
    spinMax: 2,
    flicker: 0.5,
  };

  let emitAcc = 0;
  let wave = null;
  let waveSpawned = false;
  let orbX = start.x;
  let orbY = start.y;

  return {
    duration,
    update(elapsed, dt) {
      const p = clamp(elapsed / duration, 0, 1);
      const rise = easeOutCubic(clamp(p / 0.55, 0, 1));
      orbX = start.x + Math.sin(elapsed * 0.9) * 0.014;
      orbY = start.y + rise * 0.14 + Math.sin(elapsed * 1.5) * 0.006;
      const ignite = smoothstep(0.015, 0.2, p);
      const fade = 1 - smoothstep(0.72, 1, p);
      const env = ignite * fade;
      const flicker = 0.92 + 0.08 * Math.sin(elapsed * 7.3);

      placeSprite(halo, orbX, orbY, 0.2 + 0.05 * Math.sin(elapsed * 2.4), env * 0.9);
      halo.material.rotation += dt * 0.25;
      placeSprite(rays, orbX, orbY, 1.35 + 0.1 * Math.sin(elapsed * 1.6), env * 0.3);
      rays.material.rotation -= dt * 0.1;
      placeSprite(core, orbX, orbY, 0.07 * flicker, env);

      if (!waveSpawned && p > 0.15) {
        waveSpawned = true;
        wave = waves.acquire();
        if (wave) {
          wave.reset({
            x: orbX,
            y: orbY,
            size: 0.5,
            duration: 1.15,
            color: warm,
            thickness: 0.03,
            fill: 0.03,
            intensity: 0.4,
            style: 0,
          });
          root.add(wave.mesh);
        }
      }
      if (wave) {
        const alive = wave.update(dt);
        if (!alive) {
          waves.release(wave);
          wave = null;
        }
      }

      if (field) {
        emitAcc += dt * 190 * q * env;
        const n = Math.floor(emitAcc);
        if (n > 0) {
          emitAcc -= n;
          sparkCfg.count = Math.min(n, 32);
          sparkCfg.x = orbX;
          sparkCfg.y = orbY;
          field.spawn(sparkCfg);
        }
        field.update(dt);
      }

      grade.addTint(warm, 0.02 + 0.1 * env);
      grade.raiseBloom(0.08 + 0.2 * env);
      ctx.float(0.0018 * env);
    },
    dispose() {
      if (wave) waves.release(wave);
      if (field) particles.release(field);
      disposeSprite(halo);
      disposeSprite(rays);
      disposeSprite(core);
    },
  };
}