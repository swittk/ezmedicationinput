import type { AdviceArgument, AdviceFrame, CanonicalAdditionalInstructionExpr, TextRange } from "../types";
import type { HpsgDoseFeature, HpsgMethodFeature, HpsgSynsem } from "./signature";
import type { HpsgEventSelection } from "./event-constituents";

interface BoundAction {
  origin: AdviceFrame;
  events: readonly HpsgEventSelection[];
  sourceText?: (start: number, end: number) => string;
}
const bindings = new WeakMap<AdviceFrame, BoundAction>();
const eventBindings = new WeakMap<AdviceFrame, WeakMap<HpsgEventSelection, AdviceFrame>>();
const actionDomains = new WeakMap<AdviceFrame, { span: TextRange; opaque: readonly TextRange[]; dose?: HpsgDoseFeature }>();

/** Candidate source valence is finalized before chart composition. An internal
 * phrase in a complete opaque complement cannot escape to an earlier head. */
export function registerActionValenceDomain(
  frame: AdviceFrame, span: TextRange, opaque: readonly TextRange[], dose?: HpsgDoseFeature
): void {
  actionDomains.set(frame, { span, opaque, dose });
}

function admitsSelectedComplement(frame: AdviceFrame, source: TextRange, detached: boolean): boolean {
  const domain = actionDomains.get(selectedActionOrigin(frame));
  if (!domain) return !detached;
  return domain.span.start <= source.start && source.end <= domain.span.end &&
    !domain.opaque.some(span => overlaps(span, source) && !(source.start <= span.start && span.end <= source.end));
}


export function selectedActionOrigin(frame: AdviceFrame): AdviceFrame {
  return bindings.get(frame)?.origin ?? frame;
}

/** Preserve the selected authored head when compiling a detached output shell. */
export function preserveSelectedActionOrigin(source: AdviceFrame, copy: AdviceFrame): AdviceFrame {
  bindings.set(copy, bindings.get(source) ?? { origin: source, events: [] });
  return copy;
}

/** The completed clause discharges a manner row against its actual selected
 * method head. A different authored action keeps the full selected carrier;
 * a locale must not move its qualifier onto the administration verb. */
export function closeInstructionRowValence(synsem: HpsgSynsem): HpsgSynsem {
  const rows = synsem.valence.instructions, actions = synsem.valence.instructionActions;
  if (!rows?.length || !actions?.length) return synsem;
  const method = synsem.head.method;
  const headRanges = method?.sourceRanges ?? (method?.sourceRange ? [method.sourceRange] : []);
  let changed = false;
  const instructions = rows.map(row => {
    const frame = row.frames?.length === 1 ? row.frames[0] : undefined;
    if (row.attachment !== "administration" || !frame?.args.length ||
        !frame.args.every(argument => argument.role === "manner")) return row;
    const origin = selectedActionOrigin(frame);
    if (origin === frame) return row;
    const owner = actions.find(candidate => selectedActionOrigin(candidate) === origin);
    if (!owner || headRanges.some(range => origin.span.start <= range.start && range.end <= origin.span.end))
      return row;
    changed = true;
    return { ...row, attachment: "independent" as const, frames: [owner] };
  });
  return changed ? { ...synsem, valence: { ...synsem.valence, instructions } } : synsem;
}

/** A dose daughter can discharge only the head named by its selected valence.
 * A preparation records its consuming head explicitly at construction time. */
export function doseBindingAcceptsMethod(
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined
): boolean {
  if (!dose?.actionBinding || !method?.sourceRange) return true;
  const owner = dose.actionBinding.administration ?? dose.actionBinding.frame;
  return owner.span.start <= method.sourceRange.start && method.sourceRange.end <= owner.span.end;
}

/** A selected medication-reference daughter may discharge a prior measured
 * amount. Both source heads and the registered nominal remain in the phrase. */
export function bindReferencedActionDose(
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  actions: readonly AdviceFrame[] | undefined
): HpsgDoseFeature | undefined {
  const reference = method?.doseReference, binding = dose?.actionBinding;
  if (!reference || !binding || doseBindingAcceptsMethod(dose, method) ||
      binding.frame.span.end > reference.frame.span.start ||
      reference.unit !== undefined && reference.unit !== dose.unit ||
      !actions?.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(binding.frame)) ||
      !actions.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(reference.frame))) return dose;
  return { ...dose, actionBinding: { ...binding, administration: reference.frame } };
}

/** Open bound amounts remain chart daughters until their selected head is present. */
export function hasOpenActionDose(synsem: HpsgSynsem): boolean {
  const binding = synsem.head.dose?.actionBinding;
  if (!binding) return false;
  if (!doseBindingAcceptsMethod(synsem.head.dose, synsem.head.method)) return true;
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  return !synsem.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === owner);
}

function overlaps(left: TextRange, right: TextRange): boolean {
  return left.start < right.end && right.start < left.end;
}

/** An actual selected measured nominal discharges the exact Amount licensed
 * by its selected head. Source containment and typed quantity must both agree. */
function measuredComplementDose(frame: AdviceFrame, event: HpsgEventSelection): HpsgDoseFeature | undefined {
  if (event.representation !== "instruction") return undefined;
  const dose = actionDomains.get(selectedActionOrigin(frame))?.dose;
  const amount = dose?.actionBinding?.argument, quantity = amount?.quantity, source = amount?.span;
  if (!quantity || !source) return undefined;
  return event.arguments?.some(argument => {
    const selected = argument.quantity, span = argument.span;
    return selected && span && span.start <= source.start && source.end <= span.end &&
      selected.value === quantity.value && selected.unit === quantity.unit &&
      selected.comparator === quantity.comparator &&
      selected.range?.low === quantity.range?.low && selected.range?.high === quantity.range?.high;
  }) ? dose : undefined;
}

function bindEvent(frame: AdviceFrame, event: HpsgEventSelection, sourceText?: (start: number, end: number) => string): AdviceFrame {
  if (!event.arguments?.length && event.representation !== "schedule") return frame;
  const prior = bindings.get(frame);
  if (prior && prior.events.indexOf(event) >= 0) return frame;
  const cached = eventBindings.get(frame)?.get(event);
  if (cached) return cached;
  const selected = event.arguments ?? [];
  const selectedAmount = measuredComplementDose(frame, event)?.actionBinding?.argument;
  let insertion = frame.args.length;
  const args: AdviceArgument[] = [];
  for (const argument of frame.args) {
    const provisionalScheduleNominal = argument.role === "object" || argument.role === "theme";
    // An exact schedule resolves an untyped nominal such as "1 hour". A
    // selected Time/Duration remains a source daughter of its authored action;
    // canonical schedule coverage decides only whether its wording is emitted.
    if (argument !== selectedAmount && argument.span && overlaps(argument.span, event.source) &&
        (event.representation !== "schedule" || provisionalScheduleNominal)) {
      insertion = Math.min(insertion, args.length);
    } else args.push(argument);
  }
  args.splice(insertion, 0, ...selected);
  // Each selected complement owns its relation. A later event cannot impose
  // its governor on an unrelated Time such as Immediate or a first-dose
  // reference, so retain the authored head's compatibility summary unchanged.
  const relation = frame.relation;
  const span = { start: Math.min(frame.span.start, event.source.start),
    end: Math.max(frame.span.end, event.source.end) };
  const provenance = sourceText ?? prior?.sourceText;
  const next: AdviceFrame = {
    ...frame, args, span, relation,
    ...(provenance ? { sourceText: provenance(span.start, span.end) } : {})
  };
  bindings.set(next, { origin: prior?.origin ?? frame, events: [...(prior?.events ?? []), event],
    sourceText: provenance });
  let cache = eventBindings.get(frame);
  if (!cache) eventBindings.set(frame, cache = new WeakMap());
  cache.set(event, next);
  return next;
}

/** Two daughters may retain the same authored head with different already
 * selected complement daughters. Compose those daughters by occurrence,
 * without ranking alternate frame interpretations or reading source words. */
export function mergeSelectedActionReadings(left: AdviceFrame, right: AdviceFrame): AdviceFrame | undefined {
  if (left === right) return left;
  if (selectedActionOrigin(left) !== selectedActionOrigin(right)) return undefined;
  let result = left;
  for (const selected of right.args) {
    if (!selected.medicationReferenceI18n || !selected.span) continue;
    const index = result.args.findIndex(argument => argument.role === selected.role && argument.span &&
      argument.span.start === selected.span!.start && argument.span.end === selected.span!.end);
    if (index < 0 || result.args[index].medicationReferenceI18n) continue;
    const args = result.args.slice();
    args[index] = { ...args[index], medicationReferenceI18n: selected.medicationReferenceI18n };
    result = preserveSelectedActionOrigin(result, { ...result, args });
  }
  for (const event of bindings.get(right)?.events ?? []) result = bindEvent(result, event, bindings.get(right)?.sourceText);
  return result;
}

/** A completed event cannot cut a complete selected typed nominal. The chart
 * must select compatible daughters before binding either interpretation. */
export function selectedActionEventsCompatible(
  actions: readonly AdviceFrame[] | undefined, events: readonly HpsgEventSelection[] | undefined
): boolean {
  if (!actions?.length || !events?.length) return true;
  for (const event of events) for (const action of actions) {
    if (!overlaps(action.span, event.source)) continue;
    for (const argument of action.args) {
      if (!(argument.role === "material" || argument.role === "substance" ||
          argument.role === "time" && argument.quantity) || !argument.span) continue;
      if (overlaps(argument.span, event.source) &&
          !(event.source.start <= argument.span.start && argument.span.end <= event.source.end)) return false;
    }
  }
  return true;
}

/** Discharge completed event valence against the selected enclosing command.
 * Bare event instructions retain their adjunct carrier; they create no head. */
export function bindSelectedActionEvents(
  actions: AdviceFrame[] | undefined,
  events: readonly HpsgEventSelection[] | undefined,
  instructions: CanonicalAdditionalInstructionExpr[] | undefined,
  sourceText?: (start: number, end: number) => string
): { actions: AdviceFrame[] | undefined; instructions: CanonicalAdditionalInstructionExpr[] | undefined;
  doses?: HpsgDoseFeature[] } {
  if (!actions?.length || !events?.some(event => event.arguments?.length || event.representation === "schedule"))
    return { actions, instructions };
  let selected = actions;
  let rows = instructions;
  let doses: HpsgDoseFeature[] | undefined;
  for (const event of events) {
    if (!event.arguments?.length && event.representation !== "schedule") continue;
    let ownerIndex = -1;
    for (let index = 0; index < selected.length; index++) {
      const frame = selected[index];
      if (frame.span.start > event.source.start || event.source.end > frame.span.end) continue;
      if (!admitsSelectedComplement(frame, event.source, false)) continue;
      if (ownerIndex < 0 || frame.span.end - frame.span.start <
          selected[ownerIndex].span.end - selected[ownerIndex].span.start) ownerIndex = index;
    }
    if (ownerIndex < 0) {
      // The completed adjunct can follow an independently selected cadence.
      // The closest preceding selected head is its syntactic governor; an
      // intervening selected command starts a different valence domain.
      for (let index = 0; index < selected.length; index++) {
        const frame = selected[index];
        if (frame.span.start >= event.source.start) continue;
        if (!admitsSelectedComplement(frame, event.source, true)) continue;
        if (ownerIndex < 0 || selected[ownerIndex].span.start < frame.span.start) ownerIndex = index;
      }
    }
    if (ownerIndex < 0) continue;
    const owner = selected[ownerIndex];
    const measuredDose = measuredComplementDose(owner, event);
    if (measuredDose && (!doses || doses.indexOf(measuredDose) < 0)) (doses ??= []).push(measuredDose);
    const bound = bindEvent(owner, event, sourceText);
    if (bound !== owner) {
      if (selected === actions) selected = actions.slice();
      selected[ownerIndex] = bound;
    }
    if (event.arguments?.length && rows?.length) rows = rows.map(row => {
      if (row.attachment !== "administration") return row;
      const source = row.evidence?.reduce<TextRange & { text: string } | undefined>((found, evidence) =>
        found ?? evidence.spans.find(span => span.start === event.source.start && span.end === event.source.end), undefined);
      if (!source) return row;
      const frame: AdviceFrame = {
        ...bound,
        args: event.arguments!.slice(),
        relation: event.arguments!.find(argument => argument.relation)?.relation,
        span: { ...event.source },
        sourceText: source.text
      };
      preserveSelectedActionOrigin(bound, frame);
      // Binding retains the selected adjunct wording. Complete headed
      // warnings are materialized once after graph closure, using this exact
      // action identity rather than generating a second competing row here.
      return { ...row, frames: [frame] };
    });
  }
  return { actions: selected, instructions: rows, doses };
}
