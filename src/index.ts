import { createRule } from "./rule.js";
import { loadRules, readRuleFiles } from "./dictionary.js";

const rule = createRule(loadRules, readRuleFiles);
export default rule;
