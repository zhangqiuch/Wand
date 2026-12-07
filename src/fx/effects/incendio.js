/**
 * Incendio — fire tongues and a helical fire column, embers, heat haze, warm flash.
 * @module fx/effects/incendio
 */
import * as THREE from 'three';
import { CELL } from '../textures.js';
import { MODE } from '../particles.js';
import { clamp, smoothstep, envelope, rand } from '../utils.js';
import { createSprite, disposeSprite, placeSprite } from './common.js';

/**
 * @param {import('../context.js').FxContext} ctx
 * @param {{x:number,y:number}} origin
 * @returns {import('../context.js').FxEffect}
 */
export function createIncendio(ctx, origin) {
  const { root, textures, particles, ribbons, waves, grade } = ctx;
  const duration = ctx.spell.effect.duration;
  const start = ctx.toWorld(origin.x, origin.y);
  const hot = new THREE.Color(ctx.spell.color);
  const ember = new THREE.Color(ctx.spell.accent);
  const deep = new THREE.Color(0x8f1f00);
  const white = new THREE.Color(0xffffff);
  const q = ctx.qualityScale;

  const field = particles.acquire();
  if (field) root.add(field.points);

  const flare = createSprite(textures.glow, ctx.spell.color, 0, { intensity: 1.4 });
  const heatCore = createSprite(textures.glow, ctx.spell.accent, 0, { intensity: 1.0 });
  root.add(flare, heatCore);

  const ribbonA = ribbons.acquire();
  const ribbonB = ribbons.acquire();
  const pointsX = new Float32Array(41);
  const pointsY = new Float32Array(41);
  const style = {
    colorA: hot,
    colorB: ember,
    width: 0.022,
    widthStart: 0.35,
    widthEnd: 0.04,
    tipFade: 0.14,
    opacity: 0.5,
    intensity: 1.6,
    flow: 34,
    flowFreq: 30,
    softness: 1.2,
  };
  if (ribbonA) {
    ribbonA.configure(style);
    root.add(ribbonA.mesh);
  }
  if (ribbonB) {
    ribbonB.configure(style);
    root.add(ribbonB.mesh);
  }

  const helix = [];
  if (ribbonA) helix.push({ ribbon: ribbonA, phase: 0 });
  if (ribbonB) helix.push({ ribbon: ribbonB, phase: Math.PI });

  const flameCfg = {
    count: 1,
    x: start.x,
    y: start.y,
    radius: 0.018,
    angle: -Math.PI / 2,
    angleSpread: 0.42,
    speedMin: 0.24,
    speedMax: 0.7,
    lifeMin: 0.4,
    lifeMax: 0.95,
    sizeMin: 0.02,
    sizeMax: 0.06,
    sizeEnd: 1.7,
    alpha: 0.8,
    colorA: hot,
    colorB: ember,
    cellMin: CELL.FLAME,
    cellMax: CELL.SMOKE,
    mode: MODE.RISE,
    buoyancy: 0.55,
    drag: 1.8,
    wobbleAmp: 0.03,
    wobbleFreq: 4.5,
    spinMin: -1.2,
    spinMax: 1.2,
    flicker: 0.55,
  };
  const emberCfg = {
    count: 1,
    x: start.x,
    y: start.y,
    radius: 0.05,
    speedMin: 0.35,
    speedMax: 1.2,
    lifeMin: 0.6,
    lifeMax: 1.4,
    sizeMin: 0.006,
    sizeMax: 0.018,
    sizeEnd: 0.2,
    alpha: 0.95,
    colorA: ember,
    colorB: hot,
    cellMin: CELL.SPARK,
    cellMax: CELL.STAR,
    mode: MODE.FREE,
    gravity: 0.55,
    drag: 0.9,
    flicker: 0.65,
  };

  let emitAcc = 0;
  let burstDone = false;
  let flashAge = 99;
  let wave = null;
  let ringSpawned2 = false;

  return {
    duration,
    update(elapsed, dt) {
      const p = clamp(elapsed / duration, 0, 1);
      const ignite = smoothstep(0.02, 0.13, p);
      const fade = 1 - smoothstep(0.66, 1, p);
      const active = ignite * fade;
      const burst = envelope(p, 0.08, 0.14, 0.2, 0.4);

      if (!burstDone && p > 0.11) {
        burstDone = true;
        flashAge = 0;
        ctx.shake(0.016, 0.55);
        if (field) {
          flameCfg.count = Math.round(340 * q);
          flameCfg.x = start.x;
          flameCfg.y = start.y;
          field.spawn(flameCfg);
          emberCfg.count = Math.round(160 * q);
          field.spawn(emberCfg);
        }
        wave = waves.acquire();
        if (wave) {
          wave.reset({
            x: start.x,
            y: start.y,
            size: 0.62,
            duration: 0.9,
            color: hot,
            thickness: 0.022,
            fill: 0.02,
            intensity: 0.55,
            style: 0,
          });
          root.add(wave.mesh);
        }
      }
      flashAge += dt;

      const helixHeight = 0.4 * ignite;
      const columnX = start.x;
      const columnY = start.y;
      for (let h = 0; h < helix.length; h++) {
        const ribbon = helix[h].ribbon;
        const phase = helix[h].phase;
        for (let i = 0; i <= 40; i++) {
          const t = i / 40;
          const angle = phase + t * Math.PI * 4.2 + elapsed * 3.4;
          const radius = (0.035 + 0.02 * Math.sin(t * Math.PI)) * (1 - t * 0.35);
          pointsX[i] = columnX + Math.cos(angle) * radius;
          pointsY[i] = columnY + t * helixHeight + Math.sin(angle) * radius * 0.25;
        }
        ribbon.setPath(pointsX, pointsY, 41);
        ribbon.material.uniforms.uOpacity.value = 0.62 * active;
        ribbon.advance(dt);
      }

      const flareScale = 0.14 + 0.12 * burst;
      placeSprite(flare, start.x, start.y + 0.02, flareScale, active * (0.65 + 0.25 * burst));
      flare.material.rotation += dt * 0.8;
      placeSprite(heatCore, start.x, start.y + helixHeight * 0.55, 0.28, active * 0.16);

      if (wave) {
        if (!wave.update(dt)) {
          waves.release(wave);
          wave = null;
        }
      }

      if (field) {
        emitAcc += dt * (300 * q * active + 120 * burst);
        const n = Math.floor(emitAcc);
        if (n > 0) {
          emitAcc -= n;
          flameCfg.count = Math.min(n, 40);
          flameCfg.x = start.x + rand(-0.012, 0.012);
          field.spawn(flameCfg);
        }
        field.update(dt);
      }

      const heat = 0.75 * burst + 0.35 * active;
      grade.addTint(hot, 0.03 + 0.12 * active);
      grade.raiseHeat(heat);
      grade.raiseAberration(0.35 * burst);
      grade.raiseBloom(0.1 + 0.28 * active);
      if (flashAge < 0.4) {
        const flash = (1 - flashAge / 0.4) * 0.32;
        grade.addFlash(hot, flash);
        grade.addFlash(white, flash * 0.25);
      }
    },
    dispose() {
      if (wave) waves.release(wave);
      if (field) particles.release(field);
      if (ribbonA) ribbons.release(ribbonA);
      if (ribbonB) ribbons.release(ribbonB);
      disposeSprite(flare);
      disposeSprite(heatCore);
    },
  };
}