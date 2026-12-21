import { planAdditionalInstructionFromFrames, type ParsedAdditionalInstruction } from "../advice";
import type { AdviceArgument, AdviceFrame, CanonicalAdditionalInstructionExpr } from "../types";
import type { HpsgInstructionFeature, HpsgInstructionWithholdingDaughter } from "./signature";

/** A licensed measured note and its original Action can discharge a
 * provisional Object. Only that reading may republish its latent target. */
export const measuredWordingTargets = new WeakMap<CanonicalAdditionalInstructionExpr,
  WeakMap<AdviceFrame, { amount: AdviceArgument; withholding: HpsgInstructionWithholdingDaughter }>>();

/** Select the lexical row and its existing presentation obligation, not its rendered text. */
export function selectNativeAdditionalInstruction(
  text: string, frames: readonly AdviceFrame[], uncodedText?: string,
  uncodedWording?: "selected-action-without-advice"
): HpsgInstructionFeature & ParsedAdditionalInstruction {
  const plan = planAdditionalInstructionFromFrames(text, frames, uncodedText);
  if (uncodedWording && !plan.hasRegisteredRule) return { ...plan.instruction, wordingIntent: uncodedWording };
  return plan.realizeSelectedAdvice
    ? { ...plan.instruction, wordingIntent: "selected-advice-or-source" } : plan.instruction;
}
