/**
 * Spell effect registry. Unknown ids are simply absent.
 * @module fx/effects
 */
import { createLumos } from './lumos.js';
import { createIncendio } from './incendio.js';
import { createWingardium } from './wingardium.js';
import { createAguamenti } from './aguamenti.js';
import { createAlohomora } from './alohomora.js';
import { createLocomotor } from './locomotor.js';
import { createMeteolojinx } from './meteolojinx.js';
import { createArresto } from './arresto.js';

/** @type {Record<string, (ctx: import('../context.js').FxContext, origin: {x:number,y:number}) => import('../context.js').FxEffect>} */
export const EFFECT_FACTORIES = {
  lumos: createLumos,
  incendio: createIncendio,
  wingardium: createWingardium,
  aguamenti: createAguamenti,
  alohomora: createAlohomora,
  locomotor: createLocomotor,
  meteolojinx: createMeteolojinx,
  arresto: createArresto,
};

/**
 * @param {string} spellId
 * @returns {((ctx: import('../context.js').FxContext, origin: {x:number,y:number}) => import('../context.js').FxEffect)|null}
 */
export function getEffectFactory(spellId) {
  return EFFECT_FACTORIES[spellId] || null;
}
