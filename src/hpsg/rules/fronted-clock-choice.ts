import { AdviceRelation, type TextRange } from "../../types";
import { clockPositionChoice } from "../action-scope";
import { synsemFeatureStructure } from "../feature-structure";
import { closedOperand as closed } from "../operand-closure";
import type { ScalarUnificationConstraint } from "../guarded-directive-domains";
import type { HpsgClauseContext } from "../rule-context";
import type { HpsgSign, HpsgSynsem } from "../signature";
import type { HpsgUtterance, HpsgUtteranceMember } from "../utterance-model";
import { combineSigns, selectedDailyCadence } from "../unification";
import { equalStructuredValues } from "../../stable-structure";

/** Registered Utterance construction: an original preposed alternative of
 * absolute Clock daughters supplies one unclocked administration. A comma
 * can carry that choice, but is not its license. */
const source = (sign: HpsgSign) => clockPositionChoice(sign.synsem);
const accepts = (s: HpsgSynsem) => !s.cont.utterance && !!(s.head.dose || s.head.method?.headClass === "administration") &&
  !s.head.schedule?.timeOfDay?.length;

export const frontedClockChoice = {
  link: (sign: HpsgSign) => source(sign)?.link,
  daughters: { left: (sign: HpsgSign) => !!source(sign), right: (sign: HpsgSign) => accepts(sign.synsem) },
  projected(value?: ScalarUnificationConstraint): TextRange | undefined {
    return value?.kind === "scalar-unification" && !value.members && value.clockChoiceOperand === "closed" &&
      (value.displacedClock === "point" || value.displacedClock === "delimited" && value.clockRecipientScope === "administration")
      ? value.clockChoiceLink : undefined;
  },
  assemble(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign,
    member: (sign: HpsgSign) => HpsgUtteranceMember,
    changedMember: (prior: HpsgUtteranceMember, s: HpsgSynsem, sign: undefined, phase: number,
      choice: NonNullable<HpsgUtteranceMember["choice"]>) => HpsgUtteranceMember): HpsgUtterance | undefined {
    if (!accepts(right.synsem)) return;
    const choice = source(left);
    if (!choice) return;
    const { link, split, clocks } = choice;
    const boundaries = left.synsem.cont.instructionRelationMarkers;
    if (boundaries?.some(edge => !edge.implicit || edge.kind !== AdviceRelation.Then ||
        edge.sourceRange.start < clocks[clocks.length - 1].sourceRange.end ||
        edge.sourceRange.end > right.tokens[0].sourceStart)) return;
    const scoped = { ...left.synsem, cont: { ...left.synsem.cont, coordinationMarker: undefined,
      instructionRelationMarkers: undefined } };
    const first = { ...left, synsem: scoped, fs: { ...left.fs, features: { ...left.fs.features,
      SYNSEM: synsemFeatureStructure(scoped) } } };
    const selected = combineSigns(first, right, context.deps, "hpsg.cx.utterance.clock-choice");
    if (!selected || !closed(selected)) return;
    const primary = member(selected), s = primary.synsem, schedule = s.head.schedule;
    const points = s.valence.temporal?.clocks;
    if (!schedule?.timeOfDay || !equalStructuredValues(schedule.timeOfDay, scoped.head.schedule?.timeOfDay) ||
        points?.length !== clocks.length || points.some((point, index) => point.selectedScope !== "administration" ||
          point.sourceRange !== clocks[index].sourceRange || point.arguments !== clocks[index].arguments ||
          point.values !== clocks[index].values)) return;
    const groupId = "choice-" + link.start;
    const operands = [points.slice(0, split), points.slice(split)];
    const members = operands.map((positions, index) => {
      const sourceRanges = schedule.sourceRanges?.filter(range => !operands[1 - index].some(point =>
        point.sourceRange.start === range.start && point.sourceRange.end === range.end));
      const timeOfDay: string[] = [];
      for (const point of positions) timeOfDay.push(...point.values);
      const temporal = { ...s.valence.temporal, clocks: positions };
      // Count positions inside each operand of OR. Never distribute the
      // provisional total across both branches of the selected alternative.
      const cadence = right.synsem.head.schedule;
      const local = { ...schedule, sourceRanges, timeOfDay };
      const branch = cadence?.frequency === undefined ? local : selectedDailyCadence(
        { ...local, frequency: cadence.frequency, timingCode: cadence.timingCode },
        temporal, s.cont.eventSelections);
      const synsem = { ...s, head: { ...s.head, schedule: branch },
        valence: { ...s.valence, temporal } };
      return changedMember(primary, synsem, undefined, primary.phase,
        { groupId, branchId: "branch-" + positions[0].sourceRange.start });
    });
    return { kind: "alternative", members, links: [{ kind: "alternative", from: 0, to: 1,
      sourceRange: link }] };
  }
};
