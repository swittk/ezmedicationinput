import { factoredPort, port, type KeyPart, type SemanticKey } from "./kernel";
import type { HpsgSynsem, HpsgDoseFeature } from "../hpsg/signature";
import type { HpsgUtteranceLink } from "../hpsg/utterance-model";
import type { CanonicalChoice } from "../canonical/course";
import type { AdviceFrame, TextRange } from "../types";
export interface CompositionMember {
  readonly key: SemanticKey;
  readonly sourceRange: TextRange;
  readonly synsem: HpsgSynsem;
  /** Actual original measured occurrence, never inferred from output shape. */
  readonly administration?: {readonly owner:AdviceFrame; readonly quantity:HpsgDoseFeature};
  /** The exact local Action that still has temporal valence on each exterior
   * side. Retaining a clinical dose in the interior does not expose that
   * owner through an intervening independent directive. */
  readonly temporalBoundary?: {readonly before?:AdviceFrame; readonly after?:AdviceFrame};
  readonly phase?: number;
  readonly choice?: CanonicalChoice;
  /** The exact local Action that still has temporal valence on each exterior
   * side. Retaining a clinical dose in the interior does not expose that
   * owner through an intervening independent directive. */
  readonly temporalBoundary?: {readonly before?:AdviceFrame; readonly after?:AdviceFrame};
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
}
export const memberPort = port<CompositionMember>("clinical.member", member => member.key);
/** Only live continuation obligations may be inspected by a following production.
 * Earlier independent history is retained in a packed result, never nominated again. */
export interface ProgramFrontier { readonly last: CompositionMember|null; readonly carry: object|null }
export const closedProgramPort = port<CompositionProgram>("clinical.complete-group", program => program.key);
export const programPort = factoredPort<ProgramFrontier,CompositionProgram>("clinical.program",{last:true,carry:true});
export const markerPort = port<ControlMarker>("clinical.marker", marker => marker.key);
export const keyParts = (key: SemanticKey): readonly KeyPart[] => typeof key === "string" ? [key] : key;

