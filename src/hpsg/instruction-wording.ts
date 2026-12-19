import { planAdditionalInstructionFromFrames, type ParsedAdditionalInstruction } from "../advice";
import type { AdviceFrame } from "../types";
import type { HpsgInstructionFeature } from "./signature";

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
