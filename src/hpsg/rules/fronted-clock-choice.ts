import { AdviceRelation, type TextRange } from "../../types";
import { clockPositionChoice } from "../action-scope";
import { synsemFeatureStructure } from "../feature-structure";
import { closedOperand as closed } from "../operand-closure";
import type { ScalarUnificationConstraint } from "../guarded-directive-domains";
import type { HpsgClauseContext } from "../rule-context";
import type { HpsgSign, HpsgSynsem } from "../signature";
import type { HpsgUtterance, HpsgUtteranceMember } from "../utterance-model";
import { combineSigns, selectedDailyCadence } from "../unification";
import { nativeDaughterPorts } from "../native-relation-admission";
import { originalUtteranceMember, refineUtteranceMember, publishUtterance, closedPositionChoice, closedIndependentUtterance, procedureMemberInputs, type UtteranceCurrentConstraint } from "../utterance";
import type { HpsgNativePhraseRule, HpsgActiveConstraint } from "../signature";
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


interface ClockPort extends HpsgActiveConstraint {
  source?: TextRange;
  recipient?: true;
  group?: TextRange;
  amount?: TextRange;
}
export function frontedClockChoiceRule(adjacency: HpsgNativePhraseRule<HpsgClauseContext>,
  utterance: HpsgNativePhraseRule<HpsgClauseContext>): HpsgNativePhraseRule<HpsgClauseContext> {
  return {
    id: "hpsg.phrase.fronted-clock-choice", admission: "join",
    daughterKeys: [frontedClockChoice.daughters],
    daughterPorts: context => nativeDaughterPorts(undefined, false, undefined, context.tokens),
    daughterRelation: () => ({
      left: sign => frontedClockChoice.daughters.left(sign) ? sign.span.end : -1,
      right: sign => frontedClockChoice.daughters.right(sign) ? sign.span.start : -1,
      keys(value, _left, emit) { if (value !== -1) emit(value); },
      admits: (left, right) => left !== -1 && left === right
    }),
    currentQuery(context) {
      const original = utterance.currentQuery!(context);
      if (!original) return;
      return { ...original,
        project(producer, active, value, start, end) {
          if (producer !== adjacency.restricted) return undefined;
          const source = active as ScalarUnificationConstraint;
          const query = value as UtteranceCurrentConstraint;
          const link = frontedClockChoice.projected(source);
          if (link) return { key: "clock:" + link.start + ":" + link.end, source: link } as ClockPort;
          if (query.stage !== "scalar-source" || query.source.key !== active.key ||
              query.receiving?.kind !== "scalar-administration") return;
          const read = query.receiving, amount = read.doseRange;
          if (read.hasClock || !read.constraints.administration || !read.bound && !read.unmeasured) return;
          const owned = read.directiveClosed && amount && context.tokens[start].sourceStart <= amount.start &&
            amount.end <= context.tokens[end - 1].sourceEnd ? amount : undefined;
          return { key: "receiver" + (owned ? ":" + owned.start + ":" + owned.end : ""), recipient: true, amount: owned } as ClockPort;
        }
      };
    },
    restricted: {
      resultPort: {
        production: utterance.restricted!, currentOperation: procedureMemberInputs,
        state(_context, original) {
          const port = original as ClockPort;
          return port.group && closedIndependentUtterance(port.key, 2);
        },
        current(_context, original) {
          const port = original as ClockPort;
          return port.group && closedPositionChoice(port.group, port.amount);
        }
      },
      nativeConstraintEdges: adjacency.restricted!.nativeConstraintEdges,
      daughterRoles(input) { const port = input as ClockPort; return { left: port.source ? 1 : 0, right: port.recipient ? 1 : 0 }; },
      constructedRoles(_context, producer, input) {
        if (producer !== adjacency.restricted) return { left: 0, right: 0 };
        if (!input) return { left: 1, right: 1 };
        const v = input as ScalarUnificationConstraint;
        return { left: frontedClockChoice.projected(v) ? 1:0, right: v.members === 1 ? 1:0 }; },
      classify(_context, sign) {
        const link = frontedClockChoice.link(sign), recipient = frontedClockChoice.daughters.right(sign);
        if (!link && !recipient) return;
        const amount = recipient ? sign.synsem.head.dose?.actionBinding?.argument.span : undefined;
        return { key: link ? "clock:" + link.start + ":" + link.end : "receiver" + (amount ? ":" + amount.start + ":" + amount.end : ""),
          source: link, recipient: recipient || undefined, amount } as ClockPort;
      },
      compose(_context, a, b) {
        const source = (a as ClockPort).source;
        if (!(b as ClockPort).recipient || !source) return;
        const amount = (b as ClockPort).amount;
        return { key: "clock-group:" + source.start + ":" + source.end + (amount ? ":" + amount.start + ":" + amount.end : ""),
          group: source, amount } as ClockPort;
      },
      project(_context, producer, active) {
        if (producer !== adjacency.restricted) return;
        const v = active as ScalarUnificationConstraint;
        const source = frontedClockChoice.projected(v);
        if (source) return { key: "clock:" + source.start + ":" + source.end, source } as ClockPort;
        if (v.members === 1) return null;
      }
    },
    combine(context, left, right, accept) {
      const result = frontedClockChoice.assemble(context, left, right, originalUtteranceMember, refineUtteranceMember);
      return result && publishUtterance(left, right, result, context, this.id, accept);
    }
  };
}
