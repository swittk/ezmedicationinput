import type { CanonicalChoice } from "../canonical/course";
import type { AdviceArgument, AdviceFrame, CanonicalScheduleExpr, EventTiming, TextRange } from "../types";
import type { HpsgDoseFeature, HpsgInstructionConditionDaughter, HpsgSign, HpsgScheduleFeature, HpsgSiteFeature, HpsgSynsem } from "./signature";
import type { HpsgEventSelection } from "./event-constituents-contracts";

/** Retain the same source and branch identity when a calendar or guard
 * partitions an Event choice before canonical projection. */
export function eventChoiceGroup(event: HpsgEventSelection): string {
  return "event-choice-" + event.source.start + "-" + event.source.end;
}
export function eventChoiceBranch(index: number): string { return "branch-" + (index + 1); }

/** A selected clause's semantic value. Derivation/evidence never enters the packing key. */
export interface HpsgUtteranceMember {
  synsem: HpsgSynsem;
  sourceRange: TextRange;
  phase: number;
  /** A retained antecedent is executable but does not add another authored clause. */
  authored?: false;
  /** Coordinated Time complements governed by one actual Amount daughter. */
  administrationGroup?: string;
  /** This selected cadence constrains the whole native position group.
   * Executable member schedules each carry only their own occurrences. */
  positionCadence?: HpsgScheduleFeature;
  allowance?: CanonicalScheduleExpr["sharedCount"];
  /** Authored clause daughters of one selected timing coordination. */
  daughters?: readonly HpsgUtteranceMember[];
  /** Actual links between those retained clause daughters. */
  daughterLinks?: readonly HpsgUtteranceLink[];
  choice?: CanonicalChoice;
}
/** One actual locative complement coordinates independently measured recipients. */
export interface HpsgRecipientDomain {
  owner: AdviceFrame;
  nominal: AdviceArgument;
  leftSite: HpsgSiteFeature;
  rightSite: HpsgSiteFeature;
  leftAmount: HpsgDoseFeature;
  rightAmount: HpsgDoseFeature;
}
export interface HpsgUtteranceLink {
  from: number;
  to: number;
  kind: "coordination" | "alternative" | "sequence" | "independent";
  sourceRange: TextRange;
  implicit?: true;
  phaseBoundary?: true;
  /** Two temporal readings of one elapsed edge: its local Time daughter and
   * the schedule after selecting a planned predecessor. A later condition
   * can leave the origin unobserved without losing the original interval. */
  plannedElapsed?: { local: HpsgScheduleFeature; selected: HpsgScheduleFeature };
  /** A restricted dose change selects a recurring predecessor position. */
  replacedPosition?: true;
  /** Actual right-daughter member whose cadence can close this shared head. */
  cadenceDonor?: number;
  /** This actual Then daughter selects an Amount from its complete predecessor phase. */
  prnAmountEllipsis?: true;
  /** Overt recipient of this sequence's inherited Method and Amount. */
  repeatedAdministration?: AdviceFrame;
  /** A selected coordinated recipient nominal owns its following Time. */
  recipientDomain?: HpsgRecipientDomain;
  /** The actual OTHERWISE marker, with its selected antecedent after closure. */
  condition?: HpsgInstructionConditionDaughter;
}
/** One actual adjunct whose selected discourse domain remains compositional. */
export interface HpsgUtteranceAdjunct {
  synsem: HpsgSynsem;
  sourceRange: TextRange;
  from: number;
  to: number;
  /** Original implicit independent delimiter consumed by this scope's first recipient. */
  recipientBoundary?: TextRange;
  /** A conditional consequent continues through its own coordination only. */
  alternativeGroup?: string;
  /** A whole postposed schedule daughter awaits its actual clause boundary. */
  boundaryPending?: true;
  /** An explicit later phase selects this adjunct once its own omitted head is bound. */
  pendingPhaseQualifier?: true;
}
export const utteranceAdjunctSigns = new WeakMap<HpsgUtteranceAdjunct, HpsgSign>();
/** The authored numeric compound owns its ordered meal slots, including zero doses. */
export interface HpsgMealPattern {
  sourceRange: TextRange;
  slots: readonly { value: number; event: EventTiming; sourceRange: TextRange }[];
  relation?: "before" | "after" | "with";
}
export interface HpsgUtterance {
  /** Shared adjunct scope licensed by one actual meal-pattern lexical daughter. */
  mealPattern?: HpsgMealPattern;
  kind?: HpsgUtteranceLink["kind"];
  members: readonly HpsgUtteranceMember[];
  links: readonly HpsgUtteranceLink[];
  adjuncts?: readonly HpsgUtteranceAdjunct[];
  /** A marked clause still needs its actual left conjunct. */
  pending?: Omit<HpsgUtteranceLink, "from" | "to" | "plannedElapsed" | "phaseBoundary" | "replacedPosition" | "cadenceDonor" | "recipientDomain" | "prnAmountEllipsis" | "repeatedAdministration">;
}

export const memberSigns = new WeakMap<HpsgUtteranceMember, HpsgSign>();
/** Mechanical access to the actual selected daughter, including its shared valence. */
export function selectedUtteranceClauseSigns(sign: HpsgSign | undefined): readonly HpsgSign[] | undefined {
  const value = sign?.synsem.cont.utterance;
  return value && !value.pending ? value.members.map(item => memberSigns.get(item)!) : undefined;
}


export function selectedUtteranceSourceMembers(sign: HpsgSign | undefined): readonly HpsgUtteranceMember[] | undefined {
  const value = sign?.synsem.cont.utterance;
  if (!value || value.pending) return undefined;
  const result: HpsgUtteranceMember[] = [];
  for (const member of value.members) if (member.authored !== false) result.push(...(member.daughters ?? [member]));
  return result;
}
