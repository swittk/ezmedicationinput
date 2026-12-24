import type { ClinicalAction } from "./grammar/action/terms";
import { factoredPort, port, type KeyPart, type SemanticKey } from "./kernel";
import type { HpsgSynsem, HpsgDoseFeature, HpsgInstructionConditionDaughter } from "../hpsg/signature";
import type { HpsgUtteranceLink, HpsgUtteranceMember } from "../hpsg/utterance-model";
import type { CanonicalChoice } from "../canonical/course";
import type { AdviceArgument, AdviceFrame, TextRange } from "../types";
/** Half-open positions in the original parse token vector, never character offsets. */
export interface SelectedTokenSpan {readonly start:number;readonly end:number}
export type MeasuredOccurrence = {readonly quantity:HpsgDoseFeature}&
 ({readonly owner:AdviceFrame;readonly nominal?:never}|{readonly owner?:never;readonly nominal:AdviceArgument});
export function occurrenceSource(a:MeasuredOccurrence):AdviceFrame|AdviceArgument{return a.owner??a.nominal!;}
export function occurrenceRange(a:MeasuredOccurrence):TextRange{return occurrenceSource(a).span!;}
export interface OriginalResidual {readonly delimiterStart?:number;readonly review?:"adjacent"|"comma";readonly tokens:SelectedTokenSpan;readonly range:TextRange}
export interface CompositionMember {
  readonly residual?:OriginalResidual;
  /** Only when a genuine original position is anaphoric. An implicit
   * civil frequency remains revisable until the actual positions arrive. */
  /** Distinct positions only when the original conjunctive Time established
   * their count, e.g. a fixed clock plus a named event. */
  readonly originalJointVisits?:number;
  /** The selected clinical predicate before this actual medication head. Only its
   * own coordinated dose arguments may share this governor. */
  readonly frontedMedicationGuard?:HpsgInstructionConditionDaughter;
  readonly referencedPosition?:{readonly implicitCivilVisits?:boolean;readonly serialOpportunities?:boolean};
  /** Exact source daughters in physical order. Their envelope is for display, not ownership. */
  readonly tokenSpans?:readonly SelectedTokenSpan[];
  readonly key: SemanticKey;
  readonly sourceRange: TextRange;
  readonly synsem: HpsgSynsem;
  /** An original Action still available for its own registered complements. */
  readonly selectedAction?:ClinicalAction;
  /** Reify the same selected compound with its exposed original Action
   * refined. This selected-proof operation is never an admission predicate. */
  readonly exteriorAction?:{readonly action:ClinicalAction;readonly publish:(refined:ClinicalAction)=>CompositionMember};
  readonly uncoded?:true;
  /** Actual original measured occurrence, never inferred from output shape. */
  readonly administration?: MeasuredOccurrence;
  /** The exact local Action that still has temporal valence on each exterior
   * side. Retaining a clinical dose in the interior does not expose that
   * owner through an intervening independent directive. */
  readonly temporalBoundary?: {readonly before?:AdviceFrame; readonly after?:AdviceFrame};
  /** Only selected partitions of the same source administration share this allowance. */
  readonly allowance?:HpsgUtteranceMember["allowance"];
  readonly phase?: number;
  readonly choice?: CanonicalChoice;
}
export interface CompositionProgram {
  readonly key: SemanticKey;
  readonly members: readonly CompositionMember[];
  readonly links: readonly HpsgUtteranceLink[];
}
export interface ControlMarker {
  readonly kind: "and" | "or" | "then" | "boundary";
  readonly sourceRange: TextRange;
  readonly key: SemanticKey;
  readonly terminal?: true;
  readonly listDelimiter?: true;
  /** No punctuation was authored: the actual following overt coordinator licenses this local joint. */
  readonly implicit?: true;
}
export const memberPort = port<CompositionMember>("clinical.member", member => member.key);
/** Only live continuation obligations may be inspected by a following production.
 * Earlier independent history is retained in a packed result, never nominated again. */
export interface ProgramFrontier { readonly last: CompositionMember|null; readonly carry: object|null }
export const closedProgramPort = port<CompositionProgram>("clinical.complete-group", program => program.key);
export const programPort = factoredPort<ProgramFrontier,CompositionProgram>("clinical.program",{last:true,carry:true});
export const markerPort = port<ControlMarker>("clinical.marker", marker => marker.key);
export const keyParts = (key: SemanticKey): readonly KeyPart[] => typeof key === "string" ? [key] : key;

