import type { CompositionSourceContext } from "./source-context";
import { programPort } from "./domain";
import { recognize } from "./registry";
import { projectProgram } from "./projection";

export function parseComposition(context: CompositionSourceContext) {
  const result = recognize(context).best(programPort);
  return result ? projectProgram(context, result) : undefined;
}
