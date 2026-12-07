/**
 * Aguamenti — curved water jet, droplets, splashes and ripples, cold blue grade.
 * @module fx/effects/aguamenti
 */
import * as THREE from 'three';
import { CELL } from '../textures.js';
import { MODE } from '../particles.js';
import { clamp, smoothstep, cubicPoint, rand } from '../utils.js';
import { createSprite, disposeSprite, placeSprite } from './common.js';

/**
 * @param {import('../context.js').FxContext} ctx
 * @param {{x:number,y:number}} origin
 * @returns {import('../context.js').FxEffect}
 */
export function createAguamenti(ctx, origin) {
  const { root, textures, particles, ribbons, waves, grade } = ctx;
  const duration = ctx.spell.effect.duration;
  const start = ctx.toWorld(origin.x, origin.y);
  const water = new THREE.Color(ctx.spell.color);
  const pale = new THREE.Color(ctx.spell.accent);
  const white = new THREE.Color(0xffffff);
  const deep = new THREE.Color(0x0b5f86);
  const q = ctx.qualityScale;

  const field = particles.acquire();
  if (field) root.add(field.points);

  const arcX = new Float32Array(41);
  const arcY = new Float32Array(41);
  const landingX = start.x + rand(-0.08, 0.3);
  const c1 = { x: start.x + rand(-0.06, 0.1), y: start.y + 0.34 };
  const c2 = { x: landingX - 0.08, y: 0.22 };
  const c3 = { x: landingX, y: -0.58 };
  const scratch = { x: 0, y: 0 };
  for (let i = 0; i <= 40; i++) {
    cubicPoint(start, c1, c2, c3, i / 40, scratch);
    arcX[i] = scratch.x;
    arcY[i] = scratch.y;
  }

  const ribbonStream = ribbons.acquire();
  const ribbonHighlight = ribbons.acquire();
  if (ribbonStream) {
    ribbonStream.configure({
      colorA: deep,
      colorB: water,
      width: 0.05,
      widthStart: 1,
      widthEnd: 0.7,
      tipFade: 0.08,
      opacity: 0.66,
      intensity: 1.4,
      flow: 30,
      flowFreq: 44,
      softness: 1.8,
    });
    root.add(ribbonStream.mesh);
  }
  if (ribbonHighlight) {
    ribbonHighlight.configure({
      colorA: pale,
      colorB: white,
      width: 0.016,
      widthStart: 1,
      widthEnd: 0.4,
      tipFade: 0.08,
      opacity: 0.9,
      intensity: 2.2,
      flow: 52,
      flowFreq: 60,
      softness: 1.2,
    });
    root.add(ribbonHighlight.mesh);
  }

  const head = createSprite(textures.glow, ctx.spell.accent, 0, { intensity: 2.2 });
  const source = createSprite(textures.glow, ctx.spell.color, 0, { intensity: 1.4 });
  root.add(head, source);

  if (field) {
    field.spawn({
      count: Math.round(190 * q),
      area: { x0: -ctx.viewport.width * 0.5, x1: ctx.viewport.width * 0.5, y0: -0.5, y1: -0.02 },
      lifeMin: 2.2,
      lifeMax: 3.6,
      sizeMin: 0.003,
      sizeMax: 0.009,
      sizeEnd: 1.2,
      alpha: 0.4,
      colorA: water,
      colorB: pale,
      colorMix: 0.4,
      cellMin: CELL.DUST,
      cellMax: CELL.BOKEH,
      mode: MODE.RISE,
      buoyancy: 0.008,
      drag: 0.5,
      wobbleAmp: 0.006,
      flicker: 0.25,
    });
  }

  const dropCfg = {
    count: 1,
    x: start.x,
    y: start.y,
    radius: 0.012,
    angle: Math.PI / 2,
    angleSpread: 1.2,
    speedMin: 0.12,
    speedMax: 0.5,
    lifeMin: 0.65,
    lifeMax: 1.25,
    sizeMin: 0.008,
    sizeMax: 0.02,
    sizeEnd: 0.35,
    alpha: 0.9,
    colorA: pale,
    colorB: water,
    cellMin: CELL.DROP,
    cellMax: CELL.STREAK,
    mode: MODE.FREE,
    gravity: 2.1,
    drag: 0.25,
    spinMin: -1,
    spinMax: 1,
  };
  const splashCfg = {
    count: 1,
    x: landingX,
    y: -0.48,
    radius: 0.02,
    angle: -Math.PI / 2,
    angleSpread: 1.0,
    speedMin: 0.25,
    speedMax: 0.8,
    lifeMin: 0.4,
    lifeMax: 0.9,
    sizeMin: 0.004,
    sizeMax: 0.012,
    sizeEnd: 0.2,
    alpha: 0.9,
    colorA: white,
    colorB: water,
    cellMin: CELL.DROP,
    cellMax: CELL.DROP,
    mode: MODE.FREE,
    gravity: 2.4,
    drag: 0.3,
  };

  const activeWaves = [];
  let emitAcc = 0;
  let splashTimer = 0;
  let landed = false;

  const spawnWave = (x, y, size, intensity) => {
    const wave = waves.acquire();
    if (!wave) return;
    wave.reset({
      x,
      y,
      size,
      duration: 1.1,
      color: water,
      thickness: 0.04,
      fill: 0.03,
      intensity,
      style: 1,
    });
    root.add(wave.mesh);
    activeWaves.push(wave);
  };

  return {
    duration,
    update(elapsed, dt) {
      const p = clamp(elapsed / duration, 0, 1);
      const grow = smoothstep(0.05, 0.34, p);
      const fade = 1 - smoothstep(0.62, 1, p);
      const env = smoothstep(0.02, 0.1, p) * fade;
      const count = Math.max(2, Math.min(41, Math.floor(grow * 40) + 1));

      if (ribbonStream) {
        ribbonStream.setPath(arcX, arcY, count);
        ribbonStream.material.uniforms.uOpacity.value = 0.6 * env;
        ribbonStream.advance(dt);
      }
      if (ribbonHighlight) {
        ribbonHighlight.setPath(arcX, arcY, count);
        ribbonHighlight.material.uniforms.uOpacity.value = 0.85 * env;
        ribbonHighlight.advance(dt);
      }

      const headIndex = Math.min(40, count - 1);
      const hx = arcX[headIndex];
      const hy = arcY[headIndex];
      placeSprite(head, hx, hy, 0.14 + 0.05 * Math.sin(elapsed * 9), env);
      head.material.rotation += dt * 2;
      placeSprite(source, start.x, start.y, 0.2, env * 0.6);

      if (!landed && grow > 0.98) {
        landed = true;
        splashTimer = 0;
        ctx.shake(0.004, 0.25);
      }
      if (landed) {
        splashTimer -= dt;
        if (splashTimer <= 0) {
          splashTimer = 0.55;
          if (field) {
            splashCfg.count = Math.round(22 * q);
            splashCfg.x = landingX + rand(-0.05, 0.05);
            splashCfg.y = -0.48;
            field.spawn(splashCfg);
          }
          spawnWave(landingX + rand(-0.06, 0.06), -0.44, rand(0.22, 0.4), 0.7);
        }
      }

      if (field) {
        emitAcc += dt * (180 * q * env);
        const n = Math.floor(emitAcc);
        if (n > 0) {
          emitAcc -= n;
          const t = Math.min(0.95, grow * 0.9 + rand(0, 0.1));
          const idx = Math.min(40, Math.floor(t * 40));
          dropCfg.x = arcX[idx] + rand(-0.01, 0.01);
          dropCfg.y = arcY[idx];
          dropCfg.count = Math.min(n, 26);
          field.spawn(dropCfg);
        }
        field.update(dt);
      }

      for (let i = activeWaves.length - 1; i >= 0; i--) {
        if (!activeWaves[i].update(dt)) {
          waves.release(activeWaves[i]);
          activeWaves.splice(i, 1);
        }
      }

      grade.addTint(water, 0.025 + 0.11 * env);
      grade.raiseDesat(0.08 * env);
      grade.raiseBloom(0.2 + 0.25 * env);
      grade.raiseVignette(0.36);
    },
    dispose() {
      for (const wave of activeWaves) waves.release(wave);
      activeWaves.length = 0;
      if (field) particles.release(field);
      if (ribbonStream) ribbons.release(ribbonStream);
      if (ribbonHighlight) ribbons.release(ribbonHighlight);
      disposeSprite(head);
      disposeSprite(source);
    },
  };
}