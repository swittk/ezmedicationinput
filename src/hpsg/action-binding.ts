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
const actionDomains = new WeakMap<AdviceFrame, { span: TextRange; opaque: readonly TextRange[] }>();

/** Candidate source valence is finalized before chart composition. An internal
 * phrase in a complete opaque complement cannot escape to an earlier head. */
export function registerActionValenceDomain(frame: AdviceFrame, span: TextRange, opaque: readonly TextRange[]): void {
  actionDomains.set(frame, { span, opaque });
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

function bindEvent(frame: AdviceFrame, event: HpsgEventSelection, sourceText?: (start: number, end: number) => string): AdviceFrame {
  if (!event.arguments?.length) return frame;
  const prior = bindings.get(frame);
  if (prior && prior.events.indexOf(event) >= 0) return frame;
  const cached = eventBindings.get(frame)?.get(event);
  if (cached) return cached;
  const selected = event.arguments;
  let insertion = frame.args.length;
  const args: AdviceArgument[] = [];
  for (const argument of frame.args) {
    if (argument.span && overlaps(argument.span, event.source)) {
      insertion = Math.min(insertion, args.length);
    } else args.push(argument);
  }
  args.splice(insertion, 0, ...selected);
  // The frame-level relation is only a compatibility summary. Argument
  // relations above remain authoritative for every downstream consumer.
  const relation = args.find(argument => argument.relation)?.relation ?? frame.relation;
  const span = { start: Math.min(frame.span.start, event.source.start),
    end: Math.max(frame.span.end, event.source.end) };
  const provenance = sourceText ?? prior?.sourceText;
  const next: AdviceFrame = {
    ...frame, args, span,
    ...(relation ? { relation } : {}),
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
  for (const event of bindings.get(right)?.events ?? []) result = bindEvent(result, event, bindings.get(right)?.sourceText);
  return result;
}

/** Discharge completed event valence against the selected enclosing command.
 * Bare event instructions retain their adjunct carrier; they create no head. */
export function bindSelectedActionEvents(
  actions: AdviceFrame[] | undefined,
  events: readonly HpsgEventSelection[] | undefined,
  instructions: CanonicalAdditionalInstructionExpr[] | undefined,
  sourceText?: (start: number, end: number) => string
): { actions: AdviceFrame[] | undefined; instructions: CanonicalAdditionalInstructionExpr[] | undefined } {
  if (!actions?.length || !events?.some(event => event.arguments?.length)) return { actions, instructions };
  let selected = actions;
  let rows = instructions;
  for (const event of events) {
    if (!event.arguments?.length) continue;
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
        if (frame.span.end > event.source.start) continue;
        if (!admitsSelectedComplement(frame, event.source, true)) continue;
        if (ownerIndex < 0 || selected[ownerIndex].span.start < frame.span.start) ownerIndex = index;
      }
    }
    if (ownerIndex < 0) continue;
    const owner = selected[ownerIndex];
    const bound = bindEvent(owner, event, sourceText);
    if (bound !== owner) {
      if (selected === actions) selected = actions.slice();
      selected[ownerIndex] = bound;
    }
    if (rows?.length) rows = rows.map(row => {
      if (row.attachment !== "administration") return row;
      const source = row.evidence?.reduce<TextRange & { text: string } | undefined>((found, evidence) =>
        found ?? evidence.spans.find(span => span.start === event.source.start && span.end === event.source.end), undefined);
      if (!source) return row;
      const frame: AdviceFrame = {
        ...bound,
        args: event.arguments!.slice(),
        span: { ...event.source },
        sourceText: source.text
      };
      preserveSelectedActionOrigin(bound, frame);
      return { ...row, frames: [frame] };
    });
  }
  return { actions: selected, instructions: rows };
}
