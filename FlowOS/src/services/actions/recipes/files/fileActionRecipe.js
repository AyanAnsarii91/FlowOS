import { runFileActionHandler } from "../../files/fileActionHandlers";

/**
 * FILE_ACTION recipe: delegates directly to the single guarded Jarvis pipeline.
 */
export const runFileActionRecipe = (params = {}, options = {}) =>
  runFileActionHandler(params, options);
