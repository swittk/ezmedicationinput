// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { MedicationInstructionActionDefinition, AdviceFrame, CanonicalSourceSpan, TextRange, AdviceArgument } from "./types";
export type ActionDefinition = MedicationInstructionActionDefinition;
export interface InstructionActionProgram {
  frames: AdviceFrame[];
  opaqueSpans?: CanonicalSourceSpan[];
  interleavedCadences?: Map<AdviceFrame, InterleavedCadence>;
  governedElapsedNominals?: Map<AdviceFrame, AdviceArgument>;
  /** Short Result reading to its co-generated whole Action in frames. */
  widerResults?: Map<AdviceFrame, number>;
  /** Competing original product-purpose reading of this measured lexical head. */
  measuredPurposeReadings?: Map<AdviceFrame, number>;
}
export type InterleavedCadence = TextRange & { meal?: TextRange; measuredReference?: MeasuredTemporalReference };
export type MeasuredTemporalReference = TextRange & {
  timing?: TextRange;
  clockTiming?: { arguments: AdviceArgument[]; startIndex: number; endIndex: number; sourceEnd: number };
  continuation?: { span: TextRange; lemma: string };
};
