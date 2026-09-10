import { createRule } from "./rule.js";
import { loadRules } from "./dictionary.js";

const rule = createRule(loadRules);
export = rule;
