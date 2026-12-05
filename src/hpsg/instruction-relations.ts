import { AdviceForce, AdviceRelation, type TextRange } from "../types";
import { selectedActionOrigin } from "./action-binding";
import type {
  HpsgInstructionRelation, HpsgInstructionRelationEndpoint,
  HpsgInstructionRelationMarker, HpsgSign, HpsgSynsem
} from "./signature";

function contains(outer: TextRange, inner: TextRange): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

function endpoints(sign: HpsgSign): HpsgInstructionRelationEndpoint[] {
  const result: HpsgInstructionRelationEndpoint[] = [];
  for (const action of sign.synsem.valence.instructionActions ?? []) {
    const origin = selectedActionOrigin(action);
    if (!result.some(item => item.action && selectedActionOrigin(item.action) === origin))
      result.push({ action, sourceRange: origin.span });
  }
  const { method, dose } = sign.synsem.head;
  if (method?.headClass !== "procedure" && method?.sourceRange &&
      !result.some(item => contains(item.sourceRange, method.sourceRange!)))
    result.push({ sourceRange: method.sourceRange, administration: true });
  if (dose && dose.attachmentClass !== "procedure")
    for (const range of sign.synsem.valence.temporal?.doseRanges ?? [])
      if (!result.some(item => contains(item.sourceRange, range)))
        result.push({ sourceRange: range, administration: true });
  return result;
}

function sameEndpoint(left: HpsgInstructionRelationEndpoint, right: HpsgInstructionRelationEndpoint): boolean {
  return left.action && right.action
    ? selectedActionOrigin(left.action) === selectedActionOrigin(right.action)
    : !left.action && !right.action && left.sourceRange.start === right.sourceRange.start &&
      left.sourceRange.end === right.sourceRange.end;
}

function appendRelation(result: HpsgInstructionRelation[], relation: HpsgInstructionRelation): void {
  const index = result.findIndex(item => item.kind === relation.kind &&
    sameEndpoint(item.from, relation.from) && sameEndpoint(item.to, relation.to));
  if (index < 0) result.push(relation);
  else if (result[index].implicit && !relation.implicit) result[index] = relation;
}

function permitted(relation: HpsgInstructionRelation, synsem: HpsgSynsem): boolean {
  if (relation.implicit && [relation.from.action, relation.to.action].some(action =>
      action?.force === AdviceForce.Warning || action?.force === AdviceForce.Caution)) return false;
  for (const scoped of synsem.cont.scopedAdministrations ?? []) {
    const condition = scoped.condition;
    const targets = condition.targetRanges ?? [{ start: condition.targetStart, end: condition.targetEnd }];
    const from = targets.some(target => contains(target, relation.from.sourceRange));
    const to = targets.some(target => contains(target, relation.to.sourceRange));
    // A condition scopes a coordinated program; punctuation does not add order.
    if (relation.implicit && from && to) return false;
    // A separate conditional consequent is not sequenced by punctuation or
    // by its own THEN marker. Its selected antecedent lies between the events.
    if (!from && to && relation.from.sourceRange.end <= condition.sourceStart &&
        condition.sourceEnd <= relation.to.sourceRange.start) return false;
  }
  return true;
}

/** Merge only already selected constituents. No source lookup or lexical recognition. */
export function mergeInstructionRelationContent(left: HpsgSynsem, right: HpsgSynsem):
  Pick<HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers"> {
  const relations: HpsgInstructionRelation[] = [];
  for (const relation of left.cont.instructionRelations ?? []) appendRelation(relations, relation);
  for (const relation of right.cont.instructionRelations ?? []) appendRelation(relations, relation);
  const markers: HpsgInstructionRelationMarker[] = [];
  for (const marker of [...(left.cont.instructionRelationMarkers ?? []), ...(right.cont.instructionRelationMarkers ?? [])])
    if (!markers.some(item => item.kind === marker.kind &&
        item.sourceRange.start === marker.sourceRange.start && item.sourceRange.end === marker.sourceRange.end)) markers.push(marker);
  return {
    ...(relations.length ? { instructionRelations: relations } : {}),
    ...(markers.length ? { instructionRelationMarkers: markers } : {})
  };
}

/** The binary construction closes a connective only with an event from each daughter. */
export function composeInstructionRelations(
  left: HpsgSign, right: HpsgSign, synsem: HpsgSynsem
): HpsgSynsem {
  const inherited = mergeInstructionRelationContent(left.synsem, right.synsem);
  if (!inherited.instructionRelationMarkers?.length && !inherited.instructionRelations?.length)
    return synsem;
  const relations = inherited.instructionRelations?.slice() ?? [];
  const remaining: HpsgInstructionRelationMarker[] = [];
  const leftEvents = endpoints(left), rightEvents = endpoints(right);
  for (const marker of inherited.instructionRelationMarkers ?? []) {
    // A cover across an unresolved gap cannot manufacture the missing daughter.
    if (left.span.end < right.span.start) continue;
    if (left.span.end !== right.span.start) { remaining.push(marker); continue; }
    let from: HpsgInstructionRelationEndpoint | undefined;
    let to: HpsgInstructionRelationEndpoint | undefined;
    for (const event of leftEvents)
      if (event.sourceRange.end <= marker.sourceRange.start &&
          (!from || from.sourceRange.end < event.sourceRange.end)) from = event;
    for (const event of rightEvents)
      if (marker.sourceRange.end <= event.sourceRange.start &&
          (!to || event.sourceRange.start < to.sourceRange.start)) to = event;
    if (!from || !to || sameEndpoint(from, to)) { remaining.push(marker); continue; }
    appendRelation(relations, { kind: marker.kind, from, to,
      sourceRange: marker.sourceRange, ...(marker.implicit ? { implicit: true } : {}) });
  }
  const selected = relations.filter(relation => permitted(relation, synsem));
  return { ...synsem, cont: { ...synsem.cont,
    instructionRelations: selected.length ? selected : undefined,
    instructionRelationMarkers: remaining.length ? remaining : undefined
  } };
}
