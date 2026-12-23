import type { HpsgClauseContext } from "../hpsg/rule-context";
import { programPort } from "./domain";
import { recognize } from "./registry";
import { projectProgram } from "./projection";

export function parseComposition(context: HpsgClauseContext) {
  const result = recognize(context).best(programPort);
  return result ? projectProgram(context, result) : undefined;
}
