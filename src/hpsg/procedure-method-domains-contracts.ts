// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { HpsgActiveConstraint, HpsgInstructionDirective } from "./signature";
import type { NativePortClass } from "./native-relation-admission";
import type { ProcedureMethodInterface } from "./procedure-method-interface";
import type { IndependentActionTechnique } from "./administration-technique";
import type { AdviceArgumentRole } from "../types";
export type ProcedureMethodInputConstraint = ProcedureMethodConstraint | ProcedureMaterialConstraint;
export interface ProcedureMethodConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-method";
  readonly members: 1;
  readonly rows: 0;
  readonly features: 3;
  readonly owned: number;
  readonly argumentValue: NativePortClass;
  readonly argumentStart: number;
  readonly argumentEnd: number;
  readonly actionEnd: number;
  readonly sequence?: ProcedureMethodOccurrence;
  readonly methodVerb: string;
  readonly nonfinite: boolean;
  readonly cleansing: boolean;
}
export interface ProcedureMethodOccurrence {
  readonly method: ProcedureMethodInterface;
  readonly spanStart: number;
  readonly spanEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly actionStart: number;
  readonly actionEnd: number;
  readonly originStart: number;
  readonly originEnd: number;
  readonly headStart: number;
  readonly headEnd: number;
  readonly activityForm: HpsgInstructionDirective["activityForm"];
  readonly technique: IndependentActionTechnique;
  readonly traits: number;
}
export interface ProcedureMaterialConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-material";
  readonly participant: NativePortClass;
  readonly role: AdviceArgumentRole;
  readonly members: 0;
  readonly rows: 1;
  readonly features: 2;
  readonly owned: number;
  readonly argumentValue: NativePortClass;
  readonly argumentStart: number;
  readonly argumentEnd: number;
  readonly spanStart: number;
  readonly spanEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly traits: number;
}
export interface ProcedureAtomConstraint extends HpsgActiveConstraint {
  readonly type: "head-adjunct-phrase";
  readonly sequence?: ProcedureMethodOccurrence;
  readonly kind: "procedure-atom";
  readonly members: 1;
  readonly rows: 1;
  readonly features: 4;
  readonly owned: number;
  readonly methodVerb: string;
  readonly nonfinite: boolean;
  readonly cleansing: boolean;
}
export interface MaterialValencePort {
  readonly value: NativePortClass;
  readonly start: number;
  readonly end: number;
}
