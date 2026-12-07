/**
 * Wingardium Leviosa — violet light spirals, rising feathers and dust, a levitation disc.
 * @module fx/effects/wingardium
 */
import * as THREE from 'three';
import { CELL } from '../textures.js';
import { MODE } from '../particles.js';
import { clamp, smoothstep, rand } from '../utils.js';
import { createSprite, disposeSprite, placeSprite } from './common.js';

/**
 * @param {import('../context.js').FxContext} ctx
 * @param {{x:number,y:number}} origin
 * @returns {import('../context.js').FxEffect}
 */
export function createWingardium(ctx, origin) {
  const { root, textures, particles, ribbons, grade } = ctx;
  const duration = ctx.spell.effect.duration;
  const start = ctx.toWorld(origin.x, origin.y);
  const violet = new THREE.Color(ctx.spell.color);
  const pale = new THREE.Color(ctx.spell.accent);
  const white = new THREE.Color(0xffffff);
  const q = ctx.qualityScale;

  const field = particles.acquire();
  if (field) root.add(field.points);

  const column = createSprite(textures.glow, ctx.spell.color, 0, { intensity: 1.1 });
  const disc = createSprite(textures.glow, ctx.spell.accent, 0, { intensity: 1.5 });
  const sparkA = createSprite(textures.glow, ctx.spell.accent, 0, { intensity: 2.4 });
  root.add(column, disc, sparkA);
  column.scale.set(0.4, 1.9, 1);
  disc.scale.set(0.75, 0.2, 1);

  const spiralCount = 3;
  const ribbonsList = [];
  const arrays = [];
  for (let i = 0; i < spiralCount; i++) {
    const ribbon = ribbons.acquire();
    if (!ribbon) continue;
    ribbon.configure({
      colorA: violet,
      colorB: pale,
      width: 0.014,
      widthStart: 0.15,
      widthEnd: 0.8,
      tipFade: 0.12,
      opacity: 0.55,
      intensity: 1.4,
      flow: 22,
      flowFreq: 26,
      softness: 1.4,
    });
    root.add(ribbon.mesh);
    ribbonsList.push(ribbon);
    arrays.push({ x: new Float32Array(45), y: new Float32Array(45), phase: (i / spiralCount) * Math.PI * 2 });
  }

  if (field) {
    field.spawn({
      count: Math.round(240 * q),
      area: { x0: -ctx.viewport.width * 0.5, x1: ctx.viewport.width * 0.5, y0: -0.5, y1: 0.5 },
      lifeMin: 2.0,
      lifeMax: 3.6,
      sizeMin: 0.003,
      sizeMax: 0.009,
      sizeEnd: 1.3,
      alpha: 0.42,
      colorA: violet,
      colorB: pale,
      colorMix: 0.4,
      cellMin: CELL.DUST,
      cellMax: CELL.GLOW,
      mode: MODE.RISE,
      buoyancy: 0.022,
      drag: 0.6,
      wobbleAmp: 0.012,
      wobbleFreq: 2.4,
      flicker: 0.3,
    });
    field.spawn({
      count: Math.round(54 * q),
      radius: 0.42,
      centerX: 0,
      centerY: 0.05,
      lifeMin: 1.8,
      lifeMax: 3.2,
      sizeMin: 0.018,
      sizeMax: 0.042,
      sizeEnd: 0.9,
      alpha: 0.85,
      colorA: violet,
      colorB: white,
      colorMix: 0.5,
      cell: CELL.FEATHER,
      mode: MODE.RISE,
      buoyancy: 0.03,
      drag: 0.35,
      wobbleAmp: 0.02,
      wobbleFreq: 1.8,
      spinMin: -0.9,
      spinMax: 0.9,
    });
  }

  const featherCfg = {
    count: 1,
    x: start.x,
    y: start.y,
    radius: 0.08,
    lifeMin: 1.6,
    lifeMax: 2.6,
    sizeMin: 0.014,
    sizeMax: 0.03,
    sizeEnd: 0.9,
    alpha: 0.7,
    colorA: pale,
    colorB: violet,
    cell: CELL.FEATHER,
    mode: MODE.RISE,
    buoyancy: 0.045,
    drag: 0.4,
    wobbleAmp: 0.02,
    spinMin: -1.1,
    spinMax: 1.1,
  };

  let emitAcc = 0;

  return {
    duration,
    update(elapsed, dt) {
      const p = clamp(elapsed / duration, 0, 1);
      const rise = smoothstep(0.02, 0.4, p);
      const fade = 1 - smoothstep(0.72, 1, p);
      const env = rise * fade;

      for (let r = 0; r < ribbonsList.length; r++) {
        const ribbon = ribbonsList[r];
        const data = arrays[r];
        for (let i = 0; i <= 44; i++) {
          const t = i / 44;
          const angle = data.phase + t * Math.PI * 3.6 + elapsed * (1.6 + r * 0.15);
          const radius = 0.075 + 0.035 * Math.sin(t * Math.PI * 1.5);
          data.x[i] = start.x + Math.cos(angle) * radius * (0.4 + 0.6 * rise);
          data.y[i] = start.y + t * 0.4 * rise + Math.sin(angle) * radius * 0.35;
        }
        ribbon.setPath(data.x, data.y, 45);
        ribbon.material.uniforms.uOpacity.value = 0.6 * env;
        ribbon.advance(dt);
      }

      const floatY = start.y + 0.1 + 0.02 * Math.sin(elapsed * 1.3);
      placeSprite(column, start.x, floatY + 0.12, 1, env * 0.18);
      column.scale.set(0.32 + 0.05 * Math.sin(elapsed), 1.7, 1);
      placeSprite(disc, start.x, floatY, 1, env);
      disc.scale.set(0.72 + 0.06 * Math.sin(elapsed * 2.1), 0.18, 1);
      const orbit = elapsed * 1.7;
      placeSprite(sparkA, start.x + Math.cos(orbit) * 0.16, floatY + 0.06 + Math.sin(orbit) * 0.06, 0.09, env);
      sparkA.material.rotation += dt * 2;

      if (field) {
        emitAcc += dt * 14 * q * env;
        const n = Math.floor(emitAcc);
        if (n > 0) {
          emitAcc -= n;
          featherCfg.count = Math.min(n, 3);
          featherCfg.x = start.x + rand(-0.12, 0.12);
          featherCfg.y = start.y - rand(0.02, 0.2);
          field.spawn(featherCfg);
        }
        field.update(dt);
      }

      grade.addTint(violet, 0.025 + 0.1 * env);
      grade.raiseBloom(0.2 + 0.3 * env);
      ctx.float(0.006 * env);
    },
    dispose() {
      for (const ribbon of ribbonsList) ribbons.release(ribbon);
      if (field) particles.release(field);
      disposeSprite(column);
      disposeSprite(disc);
      disposeSprite(sparkA);
    },
  };
}
