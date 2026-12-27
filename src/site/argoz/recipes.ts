// Recetas y ajustes del sitio, tal como los da /recipes.
import { type Json, isObj, isText, texts } from '../../shared/guards.ts';
import { log } from './install.ts';

export interface Confirmation {
  p?: string | null; // la petición que la confirma
  m?: string | null; // su método
  ok?: string | null; // el texto de éxito
  from?: unknown; // solo si se llegó tras una acción
}
export interface Recipe {
  event: string;
  out?: string | null; // el nombre con el que se envía
  params: Json;
  kind?: string | null;
  confirm?: Confirmation | null;
  path?: unknown;
  act?: unknown;
  preview?: unknown; // solo en depuración: aún sin aprobar
}
const optional = (x: unknown): boolean => x == null || isText(x);
// Una receta dañada no se aplica: no debe detener a las demás.
const isRecipe = (x: unknown): x is Recipe =>
  isObj(x) &&
  isText(x.event) &&
  isObj(x.params) &&
  [x.out, x.kind].every(optional) &&
  (x.confirm == null || (isObj(x.confirm) && [x.confirm.p, x.confirm.m, x.confirm.ok].every(optional)));
export let recipeSet: { recipes: Record<string, Recipe | undefined>; config: Json } = { recipes: {}, config: {} },
  SATURATED: Record<string, number> = {},
  ready = 0;
export const setReady = (): void => {
  ready = 1;
};
export function applyRecipes(res: unknown): boolean {
  if (!isObj(res) || !isObj(res.recipes)) {
    return false;
  }
  const recipes: Record<string, Recipe> = {};
  for (const fp in res.recipes) {
    const recipe = res.recipes[fp];
    if (isRecipe(recipe)) {
      recipes[fp] = recipe;
    }
  }
  res.recipes = recipes;
  const saturated = (res.saturated = Array.isArray(res.saturated) ? res.saturated : []),
    config = (res.config = isObj(res.config) ? res.config : {});
  ['ignore', 'templates', 'clear_after', 'allowed_frame_origins'].forEach(key => {
    if (!Array.isArray(config[key])) {
      delete config[key];
    }
  });
  recipeSet = { recipes, config };
  SATURATED = {};
  saturated.forEach(fp => {
    SATURATED[String(fp)] = 1;
  });
  log('recetas', Object.keys(recipes).length);
  return true;
}
// Orígenes permitidos (allowed_frame_origins): solo de ellos se leen valores de mensajes y se aceptan eventos.
export function isAllowedOrigin(origin: string): boolean {
  return texts(recipeSet.config.allowed_frame_origins).indexOf(origin) >= 0;
}
