import { hasAdviceArgumentFacts } from "../advice";
import { selectedActionOrigin } from "../action-origin";
import { AdviceArgumentRole, type CanonicalInstructionCondition, type AdviceArgument, type AdviceFrame, type TextRange } from "../types";
import { dottedDoseUnitAt } from "./quantity-lexicon";
import type { HpsgSign, HpsgSynsem } from "./signature";
import type { HpsgConditionInput } from "./condition-input";
import type { NativePayloadSource } from "./unification-contracts";
import { nativeSourceIdentity, SourceCursor, type SourceVector } from "./source-history";

export function hardConditionDelimiter(token: HpsgSign["tokens"][number]): boolean {
  return /^[;.!?]$/u.test(token.original);
}
