import { isPerDoseMarker, normalizeTokenLower } from "./lexical-classes";
import { selectedActionOrigin } from "./action-binding";
import { equalEventComplement } from "./native-relation-admission";
import { equalStructuredValues } from "../stable-structure";
import type { AdviceFrame } from "../types";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

interface Slot {
  start: number;
  end: number;
  readings: HpsgSign[];
}

function realizes(reading: HpsgSynsem, actual: HpsgSynsem, owner: AdviceFrame,
  local: boolean, requireTypedNominal: boolean): boolean {
  const event = reading.cont.eventSelections?.[0];
  if (event && !actual.cont.eventSelections?.some(selected => {
    if (selected.start !== event.start || selected.end !== event.end || selected.representation !== event.representation ||
        selected.daughters.length !== 1 || !local && (!selected.owner || selectedActionOrigin(selected.owner) !== owner))
      return false;
    const daughter = event.daughters[0], found = selected.daughters[0];
    if (equalEventComplement(found, daughter)) return !requireTypedNominal || found.nominal.kind !== "opaque";
    // The same governor can select a more specific operand within this slot.
    return daughter.nominal.kind === "opaque" && found.nominal.kind !== "opaque" &&
      found.start === daughter.start && found.end === daughter.end && found.relation === daughter.relation &&
      found.connector === daughter.connector && found.nominal.start === daughter.nominal.start &&
      found.nominal.end === daughter.nominal.end && found.quantity === daughter.quantity &&
      found.recurring === daughter.recurring && found.nominalRelation === daughter.nominalRelation &&
      found.argumentRelation === daughter.argumentRelation;
  })) return false;
  const { method, dose, route, schedule } = reading.head;
  if (method && (method.verb !== actual.head.method?.verb ||
      !equalStructuredValues(method.sourceRange, actual.head.method?.sourceRange) ||
      !actual.valence.instructionActions?.some(action => selectedActionOrigin(action) === owner))) return false;
  const selectedDose = actual.head.dose;
  if (dose && (!selectedDose || !Object.keys(dose).every(key => key === "actionBinding" ||
      dose[key as keyof typeof dose] === undefined ||
      equalStructuredValues(dose[key as keyof typeof dose], selectedDose[key as keyof typeof dose])) ||
      dose.actionBinding && (!selectedDose.actionBinding ||
        selectedActionOrigin(dose.actionBinding.frame) !== selectedActionOrigin(selectedDose.actionBinding.frame) ||
        dose.actionBinding.argument !== selectedDose.actionBinding.argument) ||
      !reading.valence.temporal?.doseRanges?.every(source => actual.valence.temporal?.doseRanges?.some(r =>
        r.start === source.start && r.end === source.end)))) return false;
  if (route && (route.code !== actual.head.route?.code || route.sourceRange &&
      !equalStructuredValues(route.sourceRange, actual.head.route?.sourceRange) &&
      !actual.head.route?.sourceRanges?.some(range => equalStructuredValues(range, route.sourceRange)))) return false;
  const site = reading.valence.site;
  if (site && (!equalStructuredValues(site.range, actual.valence.site?.range) ||
      !equalStructuredValues(site.coding, actual.valence.site?.coding) ||
      !equalStructuredValues(site.spatialRelation, actual.valence.site?.spatialRelation))) return false;
  const selected = actual.head.schedule;
  return !schedule || !!selected && Object.keys(schedule).every(key =>
    schedule[key as keyof typeof schedule] === undefined || (key === "sourceRanges" ? schedule.sourceRanges!.every(r =>
      selected.sourceRanges?.some(source => r.start === source.start && r.end === source.end)) :
      equalStructuredValues(selected[key as keyof typeof schedule], schedule[key as keyof typeof schedule])));
}

/** Factor adjacent joins at complete, source-disjoint clinical daughters.
 * All local lexical and phrasal readings compete. A cross-slot join must
 * carry the selected daughter, and the complete medication must realize
 * every source on its actual head. The ordinary agenda handles open scopes. */
export function clinicalDaughterDomains(context: HpsgClauseContext, starts: Daughters) {
  const { limit } = context;
  let owner: AdviceFrame | undefined, amount: HpsgSign | undefined;
  let introducedAt: number | undefined;
  const slots: Slot[] = [], interior: (Slot | undefined)[] = [], entry: (Slot | undefined)[] = [];
  if (!starts[0]?.some(({ sign }) => sign?.synsem.head.method?.sourceRange)) return;
  for (let start = 0; start < limit;) {
    const row = starts[start];
    if (!row?.length) return;
    let end = start;
    for (const { sign } of row) if (sign && sign.span.end > end) end = sign.span.end;
    const readings: HpsgSign[] = [];
    for (const { sign } of row) {
      if (!sign || sign.span.end !== end) continue;
      const { head, cont, valence } = sign.synsem;
      const event = cont.eventSelections?.[0];
      if (event) {
        if (cont.eventSelections!.length !== 1 || event.kind !== "complement" || event.daughters.length !== 1 ||
            event.owner || !event.representation || event.start !== start || event.end !== end) return;
      } else if (head.method) {
        const frame = valence.instructionDirectives?.[0]?.frame;
        if (!frame || !head.method.sourceRange || owner && owner !== selectedActionOrigin(frame)) return;
        owner = selectedActionOrigin(frame);
      } else if (head.dose) {
        if (!head.dose.unit || head.dose.clinicalQuantity || head.dose.unresolvedAmount || amount && amount !== sign) return;
        amount = sign;
      } else if (!head.route && !valence.site && !head.schedule?.sourceRanges?.length) continue;
      if (sign.warnings?.length || sign.consumedTokenIndices.length !== end - start) return;
      readings.push(sign);
    }
    // A neutral introducer is a real daughter. It can join only the same
    // governor's immediately following measured Amount, never a free noun.
    if (!readings.length && owner && !amount && introducedAt === undefined &&
        end === start + 1 && isPerDoseMarker(normalizeTokenLower(context.tokens[start]))) {
      for (const { sign } of row) {
        if (!sign || sign.synsem.cont.eventSyntax?.kind === "modifier") continue;
        if (sign.type !== "connector-sign" || sign.warnings?.length ||
            sign.consumedTokenIndices.length !== 1 || sign.synsem.cont.instructionRelationMarkers?.length) return;
        readings.push(sign);
      }
      introducedAt = end;
    }
    if (!readings.length) return;
    const slot = { start, end, readings };
    entry[start] = slot;
    slots.push(slot);
    for (let i = start; i < end; i++) {
      if (i !== start) interior[i] = slot;
      for (const { sign } of starts[i] ?? []) {
        if (!sign) continue;
        const { head, valence, cont, nonlocal } = sign.synsem;
        // A lexical cover can span both operands. Its single reading cannot
        // certify the phrasal alternatives licensed by an overt coordinator.
        if (cont.eventSyntax?.kind === "connector" || cont.coordinationMarker && !cont.coordinationMarker.implicit) return;
        if (sign.span.end > end || cont.guard || cont.condition || valence.prn || valence.instructionCondition ||
            valence.instructionSiteEllipsis || nonlocal?.scopeRequirements?.length ||
            valence.instructionActions?.some(frame => selectedActionOrigin(frame) !== owner) ||
            i !== start && (head.method || head.dose?.unit)) return;
      }
    }
    start = end;
  }
  if (!owner || !amount || slots.length < 2) return;
  if (introducedAt !== undefined) {
    const binding = amount.synsem.head.dose?.actionBinding;
    if (amount.span.start !== introducedAt || !binding || selectedActionOrigin(binding.frame) !== owner ||
        binding.argument?.span?.start !== amount.tokens[0].sourceStart ||
        binding.argument.span.end !== amount.tokens[amount.tokens.length - 1].sourceEnd) return;
  }
  const governor = owner;
  function owns(root: HpsgSign, requireTypedNominal: boolean): boolean {
    const course = root.synsem.cont.utterance;
    if (course && course.members.length !== 1) return false;
    const actual = course?.members[0].synsem ?? root.synsem;
    return slots.every(slot => slot.readings.some(r => realizes(r.synsem, actual, governor, false, requireTypedNominal)));
  }
  function completed(sign: HpsgSign): boolean {
    const slot = entry[sign.span.start];
    return !slot || slot.end !== sign.span.end || slot.readings.some(r => realizes(r.synsem, sign.synsem, governor, true, false));
  }
  return {
    complete(rule: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
      let root: HpsgSign | undefined;
      for (const slot of slots) {
        if (slot.readings.length !== 1) return;
        const reading = slot.readings[0];
        const outer = reading.synsem, event = outer.cont.eventSelections?.[0];
        const nominal = event?.daughters[0].nominal;
        for (let i = slot.start + 1; i < slot.end; i++) for (const { sign } of starts[i] ?? []) {
          if (!sign) continue;
          const { head, valence, cont } = sign.synsem;
          const syntax = cont.eventSyntax;
          // A product noun is licensed inside its own measured dose. Independent
          // anatomy and measured offsets need their own native attachment.
          if (head.route?.sourceRange && !(outer.head.dose && head.route.productFormKey) ||
              valence.site && !outer.valence.site || head.dose?.unit || head.method ||
              syntax?.kind === "measure" && !outer.head.schedule) return;
          if (head.schedule && !outer.head.schedule && (!nominal || nominal.start !== i ||
              sign.span.end !== nominal.end || event?.representation !== "schedule")) return;
          if (nominal?.kind === "opaque" && (syntax?.kind === "connector" || syntax?.kind === "head" ||
              syntax?.kind === "nominal" && syntax.nominal.kind !== "opaque" &&
              (sign.span.end !== nominal.end || syntax.nominal.kind !== "material" && syntax.nominal.kind !== "substance")))
            return;
        }
        root = root ? rule.combine(context, root, reading) : reading;
        if (!root) return;
      }
      return root && owns(root, false) ? root : undefined;
    },
    admits(start: number, end: number): boolean {
      const low = interior[start], high = interior[end];
      return (!low || end <= low.end) && (!high || start >= high.start) &&
        (!start || low !== undefined || high !== undefined || entry[start]?.end === end);
    },
    admitsDaughters(left: HpsgSign, right: HpsgSign): boolean {
      return completed(left) && completed(right);
    },
    owns(root: HpsgSign): boolean {
      return owns(root, true);
    }
  };
}
