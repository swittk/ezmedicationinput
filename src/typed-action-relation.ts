import type { AdviceArgument, AdviceFrame } from "./types";

/** The explicitly attached argument owns the frame's declared relation.
 * Authored labels, lexing and provider callbacks have no part in this lookup. */
export function statedFrameRelationOwner(frame: AdviceFrame): AdviceArgument | undefined {
  if (!frame.relation) return undefined;
  for (const argument of frame.args) if (argument.relation === frame.relation) return argument;
}
