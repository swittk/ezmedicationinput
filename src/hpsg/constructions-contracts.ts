// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { HpsgType, HpsgConstruction, HpsgSign } from "./signature";
import type { MedicationCondition } from "../types";
export interface HpsgConstructionSelection {
  motherType: HpsgType;
  construction: Pick<HpsgConstruction, "kind" | "operation" | "headSide">;
}
export interface ParsedMedicationGuard {
  condition: MedicationCondition;
  start: number;
  markerEnd: number;
  end: number;
  /** Administration head already selected by the guard's consequent construction. */
  administrationStart?: number;
  /** Selected registered withholding consequent; it does not administer a choice dose. */
  withholdingConsequent?: true;
  text: string;
  otherwiseHold: boolean;
  otherwise?: { start: number; end: number };
  alternative?: { start: number; end: number };
  /** Selected positive alternative dose, with an explicit or omitted administration head. */
  alternativeDoseStart?: number;
  /** Authoritative typed derivation reused by the main clause chart. */
  sign: HpsgSign;
}
