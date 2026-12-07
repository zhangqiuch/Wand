/**
 * Locomotor — book / teacup / candlestick silhouettes queue up and dance along an
 * elliptical track with yellow-green trails.
 * @module fx/effects/locomotor
 */
import * as THREE from 'three';
import { CELL } from '../textures.js';
import { MODE } from '../particles.js';
import { clamp, smoothstep, easeOutCubic, lerp, hash01, rand } from '../utils.js';
import { createSprite, disposeSprite } from './common.js';

/**
 * @param {import('../context.js').FxContext} ctx
 * @param {{x:number,y:number}} origin
 * @returns {import('../context.js').FxEffect}
 */
export function createLocomotor(ctx, origin) {
  const { root, textures, particles, ribbons, grade } = ctx;
  const duration = ctx.spell.effect.duration;
  const lime = new THREE.Color(ctx.spell.color);
  const pale = new THREE.Color(ctx.spell.accent);
  const q = ctx.qualityScale;
  const centerX = 0;
  const centerY = 0.04;
  const radiusX = 0.23;
  const radiusY = 0.12;

  const field = particles.acquire();
  if (field) root.add(field.points);

  const glyphs = [textures.book, textures.teacup, textures.candle];
  const objects = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    const sprite = createSprite(glyphs[i % glyphs.length], i % 2 === 0 ? ctx.spell.color : ctx.spell.accent, 0, { intensity: 1.5 });
    sprite.scale.set(0.085, 0.085, 1);
    root.add(sprite);
    const seed = hash01(i * 7.17 + 3.1);
    objects.push({
      sprite,
      delay: 0.14 + i * 0.22,
      seed,
      startX: (seed > 0.5 ? 1 : -1) * (ctx.viewport.width * 0.5 + 0.08),
      startY: -0.35 + seed * 0.7,
      angle0: (i / count) * Math.PI * 2 + seed * 0.5,
      speed: 1.5 + seed * 0.7,
      exitDelay: 2.75 + seed * 0.35,
    });
  }

  const ribbon = ribbons.acquire();
  const trailX = new Float32Array(30);
  const trailY = new Float32Array(30);
  if (ribbon) {
    ribbon.configure({
      colorA: lime,
      colorB: pale,
      width: 0.012,
      widthStart: 0.2,
      widthEnd: 0.2,
      tipFade: 0.1,
      opacity: 0.4,
      intensity: 1.3,
      flow: 26,
      flowFreq: 30,
      softness: 1.6,
    });
    root.add(ribbon.mesh);
  }

  if (field) {
    field.spawn({
      count: Math.round(240 * q),
      area: { x0: -ctx.viewport.width * 0.5, x1: ctx.viewport.width * 0.5, y0: -0.5, y1: 0.5 },
      lifeMin: 2.2,
      lifeMax: 3.8,
      sizeMin: 0.003,
      sizeMax: 0.009,
      sizeEnd: 1.2,
      alpha: 0.42,
      colorA: lime,
      colorB: pale,
      colorMix: 0.4,
      cellMin: CELL.DUST,
      cellMax: CELL.GLOW,
      mode: MODE.RISE,
      buoyancy: 0.012,
      drag: 0.5,
      wobbleAmp: 0.01,
      flicker: 0.3,
    });
  }

  const sparkCfg = {
    count: 1,
    x: centerX,
    y: centerY,
    radius: radiusX * 0.9,
    lifeMin: 0.4,
    lifeMax: 0.9,
    sizeMin: 0.004,
    sizeMax: 0.011,
    sizeEnd: 0.2,
    alpha: 0.85,
    colorA: pale,
    colorB: lime,
    cellMin: CELL.SPARK,
    cellMax: CELL.STAR,
    mode: MODE.FREE,
    gravity: 0.12,
    drag: 1.6,
    spinMin: -2,
    spinMax: 2,
    flicker: 0.45,
  };

  let emitAcc = 0;

  return {
    duration,
    update(elapsed, dt) {
      const p = clamp(elapsed / duration, 0, 1);
      const master = smoothstep(0.01, 0.1, p) * (1 - smoothstep(0.86, 1, p));

      for (const obj of objects) {
        const local = elapsed - obj.delay;
        const sprite = obj.sprite;
        if (local <= 0) {
          sprite.visible = false;
          continue;
        }
        sprite.visible = true;
        const enter = easeOutCubic(clamp(local / 0.7, 0, 1));
        const exit = clamp((local - obj.exitDelay) / 0.8, 0, 1);
        const angle = obj.angle0 + local * obj.speed;
        const orbitX = centerX + Math.cos(angle) * radiusX;
        const orbitY = centerY + Math.sin(angle) * radiusY + Math.sin(elapsed * 4.2 + obj.seed * 9) * 0.014;
        let x = lerp(obj.startX, orbitX, enter);
        let y = lerp(obj.startY, orbitY, enter);
        if (exit > 0) {
          y += exit * exit * 0.65;
          x += Math.sin(exit * 5 + obj.seed * 6) * 0.06;
        }
        sprite.position.set(x, y, 0);
        const scale = 0.085 * (0.7 + 0.3 * enter) * (1 - exit * 0.5);
        sprite.scale.set(scale, scale, 1);
        sprite.material.opacity = master * enter * (1 - exit);
        sprite.material.rotation = Math.sin(local * 3.4 + obj.seed * 7) * 0.25;
      }

      if (ribbon) {
        const sweep = Math.min(1, elapsed / 1.4);
        for (let i = 0; i < 30; i++) {
          const t = i / 29;
          const angle = t * Math.PI * 2 * sweep + elapsed * 1.4;
          trailX[i] = centerX + Math.cos(angle) * radiusX * 1.03;
          trailY[i] = centerY + Math.sin(angle) * radiusY * 1.03;
        }
        ribbon.setPath(trailX, trailY, 30);
        ribbon.material.uniforms.uOpacity.value = 0.42 * master;
        ribbon.advance(dt);
      }

      if (field) {
        emitAcc += dt * 90 * q * master;
        const n = Math.floor(emitAcc);
        if (n > 0) {
          emitAcc -= n;
          sparkCfg.count = Math.min(n, 13);
          field.spawn(sparkCfg);
        }
        field.update(dt);
      }

      grade.addTint(lime, 0.025 + 0.1 * master);
      grade.raiseBloom(0.18 + 0.3 * master);
    },
    dispose() {
      for (const obj of objects) disposeSprite(obj.sprite);
      if (ribbon) ribbons.release(ribbon);
      if (field) particles.release(field);
    },
  };
}
