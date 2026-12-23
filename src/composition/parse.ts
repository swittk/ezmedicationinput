import type { CompositionSourceContext } from "./source-context";
import { completedUtterance } from "./grammar/program/completion";
import { recognize } from "./registry";
import { projectProgram } from "./projection";

export function parseComposition(context: CompositionSourceContext) {
  const result = recognize(context).best(completedUtterance);
  return result ? projectProgram(context, result) : undefined;
}
