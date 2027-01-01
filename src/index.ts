import { createRule } from "./rule.js";
import { loadRules, ruleFileVersions } from "./dictionary.js";

const rule = createRule(loadRules, ruleFileVersions);
export default rule;
