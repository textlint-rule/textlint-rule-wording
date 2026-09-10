import { createRule } from "./rule.js";
import { loadRules } from "./dictionary-browser.js";

export { WordingEngine } from "./engine.js";
export { loadRules, parseDictionary } from "./dictionary-browser.js";
export type * from "./types.js";
export default createRule(loadRules);
