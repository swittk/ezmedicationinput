import { equalSynsemMeaning } from "./native-relation-admission";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOrigin } from "./action-binding";
import { selectedDirectiveClosure } from "./unification";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Inventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
interface Step { start: number; end: number; origin: AdviceFrame; after?: HpsgSign }

function programLink(row: Inventory[number]): HpsgSign | undefined {
  const sign = row?.length === 1 ? row[0].sign : undefined;
  const markers = sign?.synsem.cont.instructionRelationMarkers;
  return sign?.type === "connector-sign" && !sign.synsem.cont.coordinationMarker && markers?.length === 1 &&
    markers[0].kind === AdviceRelation.Then ? sign : undefined;
}
function independent(sign: HpsgSign): boolean {
  const { head, valence: v, cont: c, nonlocal } = sign.synsem;
  const route = head.route, implied = head.method?.procedureHead ? head.method.sourceRange : sign.type === "site-sign" ? v.site?.range : undefined;
  return Boolean(!head.dose && !head.schedule && (!head.method || head.method.headClass === "procedure" || head.method.procedureHead) &&
    !head.method?.doseReference && (!route || route.sourceRange && implied && !route.productFormKey && !route.sourceRanges?.length &&
      route.sourceRange.start === implied.start && route.sourceRange.end === implied.end) &&
    !v.instructionAmounts?.length && !v.instructionSupports?.length && !v.prn && !v.instructionReferences?.length && !v.instructionCondition &&
    !v.instructionConditionAntecedents?.length && !v.instructionWithholding?.length && !v.relativeInterval &&
    !c.guard && !c.condition && !c.clinicalAdjunct && !c.scopedAdministrations?.length && !c.utterance &&
    !sign.selectedScheduleDaughters?.length && !nonlocal?.scopeRequirements?.length);
}

/** Explicitly empty nonlocal projection and absence expose no dependency. */
function emptyNonlocal(s: HpsgSynsem): boolean {
  const value = s.nonlocal;
  if (!value) return false;
  for (const key in value) if (value[key as keyof typeof value] !== undefined) return false;
  return true;
}

/** Closed actions expose only their real sequence links. Resolve all
 * local valence before connecting the independently authored steps. */
export function procedureSequenceDomains(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const { tokens, limit } = context, steps: Step[] = [];
  let trailing: HpsgSign | undefined;
  for (let start = 0; start < limit;) {
    let origin: AdviceFrame | undefined, extent = 0;
    for (const { sign } of starts[start] ?? []) {
      const a = sign?.synsem.valence.instructionActions;
      if (!sign || !independent(sign) || a?.length !== 1 || a[0].span.start !== tokens[start].sourceStart ||
          !a[0].args.length || a[0].modality || a[0].polarity || a[0].force !== AdviceForce.Sequence) return;
      const owner = selectedActionOrigin(a[0]);
      if (origin && (origin !== owner || extent !== a[0].span.end)) return;
      origin = owner;
      extent = a[0].span.end;
    }
    if (!origin) return;
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < extent) end++;
    if (tokens[end - 1].sourceEnd !== extent) return;
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > end || !independent(sign) || sign.synsem.cont.instructionRelationMarkers?.length) return;
      if (i !== start && sign.type === "site-sign" && sign.synsem.head.route) {
        const local = sign.synsem.valence.site;
        if (!local?.range || !origin.args.some(arg => arg.role === AdviceArgumentRole.Site &&
            arg.span && arg.span.start <= local.range!.start && arg.span.end === local.range!.end &&
            arg.coding?.code === local.coding?.code && arg.coding?.system === local.coding?.system)) return;
      }
      if (i !== start && sign.synsem.valence.instructionActions?.length) return;
    }
    const marker = programLink(starts[end]);
    if (end !== limit && !marker) return;
    if (marker?.span.end === limit) trailing = marker;
    steps.push({ start, end, origin, after: trailing ? undefined : marker });
    start = marker?.span.end ?? end;
  }
  if (steps.length < 2) return;

  const domain = new Int32Array(limit), ends = new Uint8Array(limit + 1);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    domain.fill(step.end, i ? steps[i - 1].end : 0, step.end);
    ends[step.end] = 1;
    if (step.after) ends[step.after.span.end] = 1;
  }
  ends[limit] = 1;
  let separated = true;
  return {
    completeProduct(inventory: Inventory, unique: (signs: HpsgSign[]) => HpsgSign | undefined) {
      separated = false;
      const terminals: HpsgSign[] = [];
      for (const step of steps) {
        const alternatives: HpsgSign[] = [], carrierViews: HpsgSign[] = [];
        for (const { sign } of inventory[step.start] ?? []) {
          if (!sign || sign.span.end !== step.end || !independent(sign) ||
              sign.consumedTokenIndices.length !== step.end - step.start || !selectedDirectiveClosure(sign).closed ||
              sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.instructionRelations?.length) continue;
          const frames = sign.synsem.valence.instructionActions;
          if (frames?.length !== 1 || selectedActionOrigin(frames[0]) !== step.origin) continue;
          (sign.synsem.head.method ? carrierViews : alternatives).push(sign);
        }
        let witness = unique(alternatives);
        if (!witness) {
          // A duplicate lexical view can already carry the same complete
          // Action without exposing its selected local Site in SYNSEM.
          // Keep the actual Site carrier, but never invent a new one.
          const signed = alternatives.filter(sign => !!sign.synsem.valence.site);
          const typed = unique(signed);
          if (!typed || !typed.synsem.valence.site?.actionOwner) return;
          const sem = typed.synsem;
          const local = sem.valence.site;
          const frame = sem.valence.instructionActions![0];
          const range = local!.range;
          if (!range || local!.treatmentLocus || local!.administrationOwner || local!.coordination ||
              local!.destination || local!.restrictions?.length || local!.actionOwner !== frame) return;
          const carried = frame.args.some(a => a.role === AdviceArgumentRole.Site &&
            a.span?.start === range.start && a.span.end === range.end &&
            a.coding?.system === local!.coding?.system && a.coding?.code === local!.coding?.code);
          if (!carried) return;
          const projected = { ...sem, valence: { ...sem.valence, site: undefined },
            nonlocal: emptyNonlocal(sem) ? undefined : sem.nonlocal };
          for (const option of alternatives) {
            if (option === typed) continue;
            if (option.synsem.valence.site || option.warnings?.length ||
                !equalSynsemMeaning(emptyNonlocal(option.synsem)
                  ? { ...option.synsem, nonlocal: undefined } : option.synsem, projected)) return;
          }
          witness = typed;
        }
        const selected = witness.synsem.valence.instructionActions![0];
        // A procedural Method carrier cannot supply Time/Amount here. It
        // can be dropped only if the same native Action and all authored
        // arguments are retained by the complete methodless constituent.
        for (const view of carrierViews) {
          const frame = view.synsem.valence.instructionActions![0];
          if (frame.span.end !== selected.span.end ||
              !equalStructuredValues(frame.predicate, selected.predicate) ||
              !equalStructuredValues(frame.args, selected.args) || view.synsem.cont.eventSelections?.length) return;
        }
        const site = witness.synsem.valence.site;
        if (!site) { terminals.push(witness); continue; }
        const frame = witness.synsem.valence.instructionActions![0];
        if (!site.range || site.administrationOwner || site.treatmentLocus || site.coordination || site.restrictions?.length ||
            site.actionOwner && selectedActionOrigin(site.actionOwner) !== step.origin ||
            !frame.args.some(arg => arg.role === AdviceArgumentRole.Site &&
              arg.span?.start === site.range!.start && arg.span.end === site.range!.end &&
              arg.coding?.code === site.coding?.code && arg.coding?.system === site.coding?.system)) return;
        terminals.push(witness);
      }
      let root = terminals[0];
      for (let i = 1; i < steps.length; i++) {
        const marked = adjacent.combine(context, root, steps[i - 1].after!);
        const joined = marked && adjacent.combine(context, marked, terminals[i]);
        if (!joined) return;
        root = joined;
      }
      return trailing ? adjacent.combine(context, root, trailing) : root;
    },
    admits(start: number, end: number): boolean {
      return end <= domain[start] || !separated && (!start && !!ends[end] || domain[start] === 0);
    },
    unrestricted(start: number, end: number): boolean { return end <= domain[start]; },
    owns(sign: HpsgSign): boolean {
      const a = sign.synsem.valence.instructionActions, edges = sign.synsem.cont.instructionRelations;
      if (a?.length !== steps.length || edges?.length !== steps.length - 1 ||
          sign.synsem.head.dose || sign.synsem.head.schedule || sign.synsem.valence.prn) return false;
      for (let i = 0; i < steps.length; i++) {
        if (selectedActionOrigin(a[i]) !== steps[i].origin || a[i].span.end !== tokens[steps[i].end - 1].sourceEnd) return false;
        if (!i) continue;
        const edge = edges[i - 1], anchor = steps[i - 1].after!.synsem.cont.instructionRelationMarkers![0];
        if (edge.implicit !== anchor.implicit || edge.kind !== AdviceRelation.Then || edge.sourceRange !== anchor.sourceRange ||
            edge.from.action !== a[i - 1] || edge.to.action !== a[i]) return false;
      }
      return true;
    }
  };
}
