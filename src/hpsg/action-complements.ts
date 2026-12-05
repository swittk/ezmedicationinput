import { AdviceArgumentRole, type AdviceArgument, type AdviceFrame, type AdviceRelation, type TextRange } from "../types";
import { relationHasSemanticClass } from "../relation-terminology";

/** The governor and its selected nominal are one typed complement.
 * Its relation belongs to this daughter, never to a sibling selected later. */
export function governedActionComplement(
  argument: AdviceArgument | undefined,
  relation: AdviceRelation | undefined,
  source?: TextRange
): AdviceArgument | undefined {
  if (!argument || relation === undefined) return argument;
  return { ...argument, relation, span: argument.span ?? source };
}

/** Direct Sites have no governor. No Time or other sibling changes this fact. */
export function selectedActionSiteRelation(frame: AdviceFrame, site?: AdviceArgument): AdviceRelation | undefined {
  const target = site ?? frame.args.find(argument => argument.role === AdviceArgumentRole.Site) ??
    frame.args.find(argument => argument.role === AdviceArgumentRole.Object &&
      relationHasSemanticClass(argument.relation, "locative"));
  const relation = target?.relation;
  return relation && relationHasSemanticClass(relation, "locative") ? relation : undefined;
}

/** The legacy frame summary names this already-selected temporal daughter. */
export function frameRelationNamesTemporalArgument(frame: AdviceFrame, argument: AdviceArgument): boolean {
  return frame.relation !== undefined && argument.relation === frame.relation &&
    (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Activity);
}
