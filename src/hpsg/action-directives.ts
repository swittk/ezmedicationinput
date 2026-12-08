import type { HpsgInstructionRelationView } from "./native-relation-projection";
import { composedAdviceCodingDefinition, hasAdviceArgumentFacts, matchComposedAdviceCodings, realizeAdviceFramesText } from "../advice";
import { isMedicationDosageFormConcept } from "../instruction-concept-terminology";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type AdviceArgument, type AdviceFrame, type CanonicalSourceSpan, type TextRange, type CanonicalAdditionalInstructionExpr } from "../types";
import { relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import { preserveSelectedActionOrigin, selectedActionOrigin, selectedActionOwnsMethod } from "./action-binding";
import { coordinationConnectorKind } from "./lexical-classes";
import type { HpsgInstructionCoordination, HpsgInstructionDirective, HpsgInstructionRelationMarker, HpsgSign, HpsgSynsem } from "./signature";

export function mergeInstructionDirectives(left: HpsgSynsem["valence"]["instructionDirectives"],
  right: HpsgSynsem["valence"]["instructionDirectives"]): HpsgSynsem["valence"]["instructionDirectives"] {
  if (!left?.length) return right;
  if (!right?.length || left === right) return left;
  let result: HpsgInstructionDirective[] | undefined;
  for (let i = 0; i < right.length; i++) {
    const item = right[i];
    const itemOrigin = selectedActionOrigin(item.frame);
    const list = result ?? left;
    let found = false;
    for (let j = 0; j < list.length; j++) {
      const value = list[j];
      if (value === item || value.frame === item.frame || selectedActionOrigin(value.frame) === itemOrigin) {
        found = true;
        break;
      }
    }
    if (!found) {
      if (!result) result = left.slice();
      result.push(item);
    }
  }
  return result ?? left;
}

export function mergeInstructionCoordinations(left: HpsgSynsem["valence"]["instructionCoordinations"],
  right: HpsgSynsem["valence"]["instructionCoordinations"]): HpsgSynsem["valence"]["instructionCoordinations"] {
  if (!left?.length) return right;
  if (!right?.length || left === right) return left;
  let result: HpsgInstructionCoordination[] | undefined;
  for (let i = 0; i < right.length; i++) {
    const item = right[i];
    const leftOrigin = selectedActionOrigin(item.left);
    const rightOrigin = selectedActionOrigin(item.right);
    const list = result ?? left;
    let found = false;
    for (let j = 0; j < list.length; j++) {
      const value = list[j];
      if (value.coordination === item.coordination &&
          (value.left === item.left || selectedActionOrigin(value.left) === leftOrigin) &&
          (value.right === item.right || selectedActionOrigin(value.right) === rightOrigin)) {
        found = true;
        break;
      }
    }
    if (!found) {
      if (!result) result = left.slice();
      result.push(item);
    }
  }
  return result ?? left;
}

export function hasOpenInstructionDirective(synsem: HpsgSynsem): boolean {
  return Boolean(synsem.valence.instructionDirectives?.some(directive =>
    synsem.valence.instructionActions?.some(action => selectedActionOrigin(action) === selectedActionOrigin(directive.frame) &&
      (directive.requiredPolarity && (action.polarity ?? AdvicePolarity.Affirm) !== directive.requiredPolarity ||
        // A physical Amount cannot close a recipient nominal. This obligation
        // follows the exact provisional Object; selected complement discharge
        // removes that Object without hiding either actual nominal daughter.
        directive.directObjectCategory === "recipient" && directive.directObjectCoordinations?.some(nominal =>
          action.args.indexOf(nominal.argument) >= 0 &&
          (nominal.left.role === AdviceArgumentRole.Amount || nominal.right.role === AdviceArgumentRole.Amount))))));
}

/** An actual independent THEN closes the command boundary. Its right action
 * cannot await a shared negative directive from outside that selected sequence.
 * Actual coordination still supplies its own shared-directive possibility. */
export function selectedInstructionDirectivesCompatible(
  synsem: HpsgSynsem, relationView?: HpsgInstructionRelationView
): boolean {
  const directives = synsem.valence.instructionDirectives;
  if (!directives?.length) return true;
  const relationSlots = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
  if (!relationSlots) return true;
  for (let d = 0; d < directives.length; d++) {
    const directive = directives[d];
    if (!directive.requiredPolarity) continue;
    const origin = selectedActionOrigin(directive.frame);
    const action = synsem.valence.instructionActions?.find(frame => frame === directive.frame || selectedActionOrigin(frame) === origin);
    if (!action || (action.polarity ?? AdvicePolarity.Affirm) === directive.requiredPolarity) continue;
    if (synsem.valence.instructionCoordinations?.some(edge => edge.right === origin || selectedActionOrigin(edge.right) === origin)) continue;
    for (let index = 0; index < relationSlots; index++) {
      const relation = relationView ? relationView.relationAtSlot(index) : synsem.cont.instructionRelations![index];
      if (relation?.kind === AdviceRelation.Then && !relation.implicit &&
          relation.from.action && relation.to.action &&
          (relation.to.action === origin || selectedActionOrigin(relation.to.action) === origin)) return false;
    }
  }
  return true;
}

export function temporalArgument(argument: AdviceArgument, frame: AdviceFrame): boolean {
  return argument.role === AdviceArgumentRole.Duration || argument.role === AdviceArgumentRole.Time ||
    (argument.role === AdviceArgumentRole.Activity || argument.role === AdviceArgumentRole.Result) &&
      relationHasSemanticClass(argument.relation ?? frame.relation, "temporal");
}

/** An opaque final daughter retains its authored argument. Only its local
 * selected comma/coordinator closes a direct action list; internal nominal
 * coordination and governed complements keep their own constituent. */
function opaqueDirectiveTerminal(frame: AdviceFrame, head: HpsgInstructionDirective,
  tokens: HpsgSign["tokens"]): boolean {
  if (head.unresolvedCoordinationTail?.closed) return true;
  return frame.args.some(argument => {
    if (!argument.span || argument.relation || argument.coding || argument.codings?.length ||
        argument.conceptId || argument.components?.length ||
        [AdviceArgumentRole.Object, AdviceArgumentRole.Theme, AdviceArgumentRole.Substance].indexOf(argument.role) < 0) return false;
    const members = tokens.filter(token => head.head.end <= token.sourceStart &&
      token.sourceEnd <= argument.span!.end);
    let commas = 0, words = 0;
    for (let index = 0; index < members.length; index++) {
      const token = members[index];
      if (token.original === ",") { commas++; continue; }
      const coordination = coordinationConnectorKind(token.original);
      if (coordination !== "unknown") {
        return token.sourceEnd < argument.span!.end &&
          (words === 0 || commas === 1 && members[index - 1]?.original === ",");
      }
      words++;
    }
    return false;
  });
}

function unresolvedWarningNominal(from: AdviceFrame, before: HpsgInstructionDirective,
  to: AdviceFrame, after: HpsgInstructionDirective) {
  if (from.polarity !== AdvicePolarity.Negate || from.args.length || !before.explicit ||
      before.dependent || before.complementRelation || after.explicit) return undefined;
  return after.directObjectCoordinations?.find(value => to.args.indexOf(value.argument) >= 0 &&
    !value.argument.relation && hasAdviceArgumentFacts(value.left) &&
    value.right.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(value.right));
}

/** The same actual implicit directive boundary cannot partition an unclosed
 * warning into separate administrations under another binary association. */
export function hasUnresolvedWarningBoundary(left: HpsgSynsem, right: HpsgSynsem, range: TextRange): boolean {
  let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
  let from: AdviceFrame | undefined, to: AdviceFrame | undefined;
  for (const directive of left.valence.instructionDirectives ?? []) {
    if (directive.head.end > range.start || before && before.head.end >= directive.head.end) continue;
    const action = left.valence.instructionActions?.find(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(directive.frame));
    if (action) { before = directive; from = action; }
  }
  for (const directive of right.valence.instructionDirectives ?? []) {
    if (directive.head.start < range.end || after && after.head.start <= directive.head.start) continue;
    const action = right.valence.instructionActions?.find(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(directive.frame));
    if (action) { after = directive; to = action; }
  }
  return Boolean(before && after && from && to && unresolvedWarningNominal(from, before, to, after));
}

/** An implicit negative list with an unproved final nominal keeps one source
 * domain. Neither an affirmative tail nor an invented negative action closes it. */
function unresolvedWarningDaughters(left: HpsgSign, right: HpsgSign,
  leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem,
  edges: readonly HpsgInstructionCoordination[], selected: ReadonlyMap<AdviceFrame, AdviceFrame>,
  facts: ReadonlyMap<AdviceFrame, HpsgInstructionDirective>, sourceText: (start: number, end: number) => string
): { left: HpsgSynsem; right: HpsgSynsem; sourceOwned: CanonicalSourceSpan } | null | undefined {
  for (const edge of edges) {
    if (!edge.implicit || edge.coordination !== "conjunction") continue;
    const fromOrigin = selectedActionOrigin(edge.left), toOrigin = selectedActionOrigin(edge.right);
    const from = selected.get(fromOrigin), to = selected.get(toOrigin);
    const before = facts.get(fromOrigin), after = facts.get(toOrigin);
    if (!from || !to || !before || !after || !unresolvedWarningNominal(from, before, to, after)) continue;
    // These exact selected heads and their complete source must close first.
    // A larger association cannot use an unfinished warning as a positive head.
    if (left.span.end !== right.span.start ||
        left.consumedTokenIndices.length !== left.span.end - left.span.start ||
        right.consumedTokenIndices.length !== right.span.end - right.span.start ||
        !leftSynsem.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === fromOrigin) ||
        !rightSynsem.valence.instructionActions?.length ||
        rightSynsem.valence.instructionActions.some(frame => selectedActionOrigin(frame) !== toOrigin) ||
        right.tokens[right.tokens.length - 1]?.sourceEnd !== to.span.end ||
        rightSynsem.head.dose || rightSynsem.valence.instructionAmounts?.length ||
        rightSynsem.cont.condition || rightSynsem.cont.clinicalAdjunct || rightSynsem.cont.scopedAdministrations?.length ||
        leftSynsem.head.method && selectedActionOwnsMethod(from, leftSynsem.head.method)) return null;
    const ownsFrom = (frame: AdviceFrame) => selectedActionOrigin(frame) === fromOrigin;
    const rows = leftSynsem.valence.instructions;
    if (rows?.some(row => row.frames?.some(ownsFrom) && row.frames.some(frame => !ownsFrom(frame)))) return null;
    const sourceRange = { start: from.span.start, end: to.span.end,
      text: sourceText(from.span.start, to.span.end) };
    const instruction: CanonicalAdditionalInstructionExpr = {
      text: sourceRange.text, frames: [], attachment: "administration",
      evidence: [{ rule: "hpsg.cx.unresolved-directive", lexicalCategory: "instruction", clinicalKind: "unresolved",
        spans: [sourceRange] }]
    };
    const leftActions = leftSynsem.valence.instructionActions.filter(frame => !ownsFrom(frame));
    const leftDirectives = leftSynsem.valence.instructionDirectives?.filter(value => !ownsFrom(value.frame));
    const remainingEdges = leftSynsem.valence.instructionCoordinations?.filter(value =>
      !ownsFrom(value.left) && !ownsFrom(value.right));
    const relations = leftSynsem.cont.instructionRelations?.filter(value =>
      !(value.from.action && ownsFrom(value.from.action)) && !(value.to.action && ownsFrom(value.to.action)));
    const markers = leftSynsem.cont.instructionRelationMarkers?.filter(value =>
      value.sourceRange.start !== edge.sourceRange.start || value.sourceRange.end !== edge.sourceRange.end);
    const coordination = leftSynsem.cont.coordinationMarker;
    return { sourceOwned: sourceRange,
      left: { ...leftSynsem, valence: { ...leftSynsem.valence,
        instructionActions: leftActions.length ? leftActions : undefined,
        instructionDirectives: leftDirectives?.length ? leftDirectives : undefined,
        instructionCoordinations: remainingEdges?.length ? remainingEdges : undefined,
        instructions: [...(rows?.filter(row => !row.frames?.some(ownsFrom)) ?? []), instruction]
      }, cont: { ...leftSynsem.cont,
        instructionRelations: relations?.length ? relations : undefined,
        instructionRelationMarkers: markers?.length ? markers : undefined,
        coordinationMarker: coordination?.sourceRange?.start === edge.sourceRange.start &&
          coordination.sourceRange.end === edge.sourceRange.end ? undefined : coordination
      } },
      // The actual tail and its selected Event remain derivation daughters.
      right: { head: {}, valence: {}, cont: {} }
    };
  }
  return undefined;
}

/** Only actual head/connective daughters establish a shared directive. Intrinsic
 * argument candidates cannot establish a relation to a neighboring command. */
export function actionDirectiveDaughters(left: HpsgSign, right: HpsgSign,
  leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem, coordinate: boolean,
  sourceText?: (start: number, end: number) => string
): { left: HpsgSynsem; right: HpsgSynsem; sourceOwned?: CanonicalSourceSpan } | null | undefined {
  const leftDirectives = leftSynsem.valence.instructionDirectives;
  const rightDirectives = rightSynsem.valence.instructionDirectives;
  if (!leftDirectives?.length && !rightDirectives?.length) return undefined;
  const directives = mergeInstructionDirectives(leftDirectives, rightDirectives);
  let coordinations = mergeInstructionCoordinations(leftSynsem.valence.instructionCoordinations, rightSynsem.valence.instructionCoordinations);
  const adjacent = left.span.end === right.span.start &&
    left.consumedTokenIndices.length === left.span.end - left.span.start &&
    right.consumedTokenIndices.length === right.span.end - right.span.start;
  const leftActions = leftSynsem.valence.instructionActions;
  const rightActions = rightSynsem.valence.instructionActions;
  const hasActionIn = (actions: readonly AdviceFrame[], frame: AdviceFrame, origin: AdviceFrame): boolean => {
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      if (action === frame || action === origin || selectedActionOrigin(action) === origin) return true;
    }
    return false;
  };
  if (coordinate && adjacent && directives?.length && leftActions?.length && rightActions?.length) {
    const marker = leftSynsem.cont.coordinationMarker ?? rightSynsem.cont.coordinationMarker;
    const range = marker?.sourceRange;
    if (range && (marker?.coordination === "conjunction" || marker?.coordination === "disjunction")) {
      let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
      for (let i = 0; i < directives.length; i++) {
        const directive = directives[i];
        const canBeBefore = directive.head.end <= range.start && (!before || before.head.end < directive.head.end);
        const canBeAfter = range.end <= directive.head.start && (!after || directive.head.start < after.head.start);
        if (!canBeBefore && !canBeAfter) continue;
        const origin = selectedActionOrigin(directive.frame);
        if (canBeBefore && hasActionIn(leftActions, directive.frame, origin)) before = directive;
        if (canBeAfter && hasActionIn(rightActions, directive.frame, origin)) after = directive;
      }
      if (before && after) coordinations = mergeInstructionCoordinations(coordinations, [
        marker.implicit
          ? { left: before.frame, right: after.frame, coordination: marker.coordination, sourceRange: range, implicit: true as const }
          : { left: before.frame, right: after.frame, coordination: marker.coordination, sourceRange: range }
      ]);
    }
  }
  // Adjacent complete action daughters can form an asyndetic list. The
  // eventual closed coordination, not adjacency alone, licenses a directive.
  if (adjacent && directives?.length && leftActions?.length && rightActions?.length) {
    let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
    for (let i = 0; i < directives.length; i++) {
      const value = directives[i];
      const canBeBefore = !before || value.head.start > before.head.start;
      const canBeAfter = !after || value.head.start < after.head.start;
      if (!canBeBefore && !canBeAfter) continue;
      const origin = selectedActionOrigin(value.frame);
      if (canBeBefore && hasActionIn(leftActions, value.frame, origin)) before = value;
      if (canBeAfter && hasActionIn(rightActions, value.frame, origin)) after = value;
    }
    const beforeOrigin = before && selectedActionOrigin(before.frame);
    const from = before && leftActions.find(action => action === before!.frame || action === beforeOrigin || selectedActionOrigin(action) === beforeOrigin);
    const fromEnd = from && selectedActionOrigin(from).span.end;
    let commaMarker: HpsgInstructionRelationMarker | undefined;
    if (from && after && !after.explicit) {
      const afterStart = after.head.start;
      const matches = (marker: HpsgInstructionRelationMarker) => {
        if (!(marker.kind === AdviceRelation.Then && marker.implicit &&
            marker.sourceRange.start === fromEnd && marker.sourceRange.end <= afterStart)) return false;
        const comma = (token: HpsgSign["tokens"][number]) => token.original === "," &&
          token.sourceStart === marker.sourceRange.start && token.sourceEnd === marker.sourceRange.end;
        return left.tokens.some(comma) || right.tokens.some(comma);
      };
      commaMarker = leftSynsem.cont.instructionRelationMarkers?.find(matches) ??
        rightSynsem.cont.instructionRelationMarkers?.find(matches);
    }
    if (commaMarker) coordinations = mergeInstructionCoordinations(coordinations, [{
      left: before!.frame, right: after!.frame, coordination: "conjunction", implicit: true,
      sourceRange: commaMarker.sourceRange
    }]);
    const boundary = right.tokens[0]?.sourceStart;
    let gapMarker = false;
    if (before && after) {
      const beforeEnd = before.head.end, afterStart = after.head.start;
      const withinGap = (marker: { sourceRange?: { start: number; end: number } } | undefined) =>
        Boolean(marker?.sourceRange && beforeEnd <= marker.sourceRange.start && marker.sourceRange.end <= afterStart);
      gapMarker = withinGap(leftSynsem.cont.coordinationMarker) || withinGap(rightSynsem.cont.coordinationMarker) ||
        Boolean(leftSynsem.cont.instructionRelationMarkers?.some(withinGap) ||
          rightSynsem.cont.instructionRelationMarkers?.some(withinGap));
    }
    const last = left.tokens[left.tokens.length - 1];
    const comma = from && last?.original === "," && last.sourceStart === fromEnd;
    if (from && after && !after.explicit && !gapMarker && boundary === after.head.start &&
        (last?.sourceEnd === fromEnd || comma))
      coordinations = mergeInstructionCoordinations(coordinations, [{ left: before!.frame, right: after.frame,
        coordination: "conjunction", implicit: true, sourceRange: comma
          ? { start: last.sourceStart, end: last.sourceEnd } : { start: boundary, end: boundary } }]);
  }
  if (!coordinations?.length || !directives?.length) return undefined;
  const selected = new Map<AdviceFrame, AdviceFrame>();
  for (const action of [...(leftSynsem.valence.instructionActions ?? []), ...(rightSynsem.valence.instructionActions ?? [])])
    selected.set(selectedActionOrigin(action), action);
  const facts = new Map(directives.map(value => [selectedActionOrigin(value.frame), value] as const));
  const tokens = [...left.tokens, ...right.tokens];
  const actual = directives.filter(value => selected.has(selectedActionOrigin(value.frame)));
  // A previously completed punctuation relation still supplies its actual
  // connective daughter when another action extends the selected list.
  for (const relation of [...(leftSynsem.cont.instructionRelations ?? []),
    ...(rightSynsem.cont.instructionRelations ?? [])]) {
    if (!relation.implicit || !relation.from.action || !relation.to.action ||
        !tokens.some(token => token.original === "," &&
          token.sourceStart === relation.sourceRange.start && token.sourceEnd === relation.sourceRange.end)) continue;
    coordinations = mergeInstructionCoordinations(coordinations, [{
      left: relation.from.action, right: relation.to.action, coordination: "conjunction",
      sourceRange: relation.sourceRange, implicit: true
    }])!;
  }
  const edges = coordinations.map(edge => {
    let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
    for (const fact of actual) {
      if (fact.head.end <= edge.sourceRange.start && (!before || before.head.end < fact.head.end)) before = fact;
      if (edge.sourceRange.end <= fact.head.start && (!after || fact.head.start < after.head.start)) after = fact;
    }
    return before && after ? { ...edge, left: before.frame, right: after.frame } : edge;
  }).sort((a, b) => a.sourceRange.start - b.sourceRange.start);
  coordinations = edges;
  const unresolved = sourceText && unresolvedWarningDaughters(left, right, leftSynsem, rightSynsem,
    edges, selected, facts, sourceText);
  if (unresolved !== undefined) return unresolved;
  const terminals = new Set<AdviceFrame>();
  for (const fact of actual) {
    const frame = selected.get(selectedActionOrigin(fact.frame))!;
    if (opaqueDirectiveTerminal(frame, fact, tokens)) terminals.add(selectedActionOrigin(frame));
  }
  const closed = new Set<AdviceFrame>(terminals);
  for (let index = edges.length - 1; index >= 0; index--) {
    const edge = edges[index], from = selectedActionOrigin(edge.left), to = selectedActionOrigin(edge.right);
    if (facts.get(to)?.explicit) continue;
    if (!edge.implicit || closed.has(to)) { closed.add(from); closed.add(to); }
  }
  const directiveScope = new Map<AdviceFrame, "directive" | "without">();
  for (const fact of directives) if (selected.get(selectedActionOrigin(fact.frame))?.polarity === AdvicePolarity.Negate) {
    if (fact.complementRelation === AdviceRelation.Without) directiveScope.set(selectedActionOrigin(fact.frame), "without");
    else if (fact.explicit && !fact.dependent) directiveScope.set(selectedActionOrigin(fact.frame), "directive");
  }
  for (const edge of edges) {
    const from = selected.get(selectedActionOrigin(edge.left)), to = selected.get(selectedActionOrigin(edge.right));
    const directive = facts.get(selectedActionOrigin(edge.right));
    if (from && to && directive && (from.args.some(argument => argument.relation === AdviceRelation.Without) ||
        facts.get(selectedActionOrigin(from))?.complementRelation === AdviceRelation.Without)) {
      const independent = edge.coordination === "conjunction" && (directive.implicitComplement ||
        to.args.some(argument => [AdviceArgumentRole.Object, AdviceArgumentRole.Theme,
          AdviceArgumentRole.Substance, AdviceArgumentRole.Site, AdviceArgumentRole.Container].indexOf(argument.role) >= 0 &&
          argument.conceptId !== "product" && argument.conceptId !== "medication-dose" &&
          argument.conceptId !== "medication-administration"));
      // A subordinate action closes the selected WITHOUT body's coordination.
      // It cannot also be an independent command coordinated with its governor.
      if (directive.activityForm === "nonfinite" || directive.activityForm === "dual-use" && !independent) return null;
      // A finite independent command is outside that complement and keeps its
      // own polarity even when the governing command itself is negative.
      continue;
    }
    if (!from || !to || from.polarity !== AdvicePolarity.Negate || !directive ||
        !directiveScope.has(selectedActionOrigin(from))) continue;
    const scope = directiveScope.get(selectedActionOrigin(from))!;
    if (scope === "directive" && edge.implicit && !closed.has(selectedActionOrigin(to))) continue;
    if (scope === "without") {
      // A subordinate verbal form can share WITHOUT. A finite command retains
      // its own polarity, including an independently authored material object.
      const independent = edge.coordination === "conjunction" && (directive.implicitComplement || to.args.some(argument =>
        [AdviceArgumentRole.Object, AdviceArgumentRole.Theme, AdviceArgumentRole.Substance,
          AdviceArgumentRole.Site, AdviceArgumentRole.Container].indexOf(argument.role) >= 0 &&
        argument.conceptId !== "product" && argument.conceptId !== "medication-dose" &&
        argument.conceptId !== "medication-administration"));
      if (directive.activityForm !== "nonfinite" &&
          !(directive.activityForm === "dual-use" && !independent)) continue;
    }
    if (directive.explicit) {
      if (to.polarity === AdvicePolarity.Negate) directiveScope.set(selectedActionOrigin(to), scope);
      continue;
    }
    const withholding = [...(leftSynsem.valence.instructionWithholding ?? []),
      ...(rightSynsem.valence.instructionWithholding ?? [])].some(value =>
      selectedActionOrigin(value.frame) === selectedActionOrigin(from));
    const followUp = to.predicate.semanticClass === "medical_advice" ||
      to.predicate.semanticClass === "communicate" && to.args.some(argument =>
        [AdviceArgumentRole.Object, AdviceArgumentRole.Theme, AdviceArgumentRole.Substance,
          AdviceArgumentRole.Site, AdviceArgumentRole.Container].indexOf(argument.role) >= 0 &&
        !isMedicationDosageFormConcept(argument.conceptId));
    if (scope === "directive" && edge.coordination === "conjunction" && withholding && followUp) continue;
    directiveScope.set(selectedActionOrigin(to), scope);
    if (to.polarity !== AdvicePolarity.Negate || to.polaritySource !== "shared" || !to.modality && from.modality)
      selected.set(selectedActionOrigin(to), preserveSelectedActionOrigin(to, { ...to,
        polarity: AdvicePolarity.Negate, polaritySource: "shared", force: AdviceForce.Warning,
        modality: to.modality ?? from.modality }));
    // A Time inside this actual closed warning-list member belongs to its
    // selected action. A shorter action cannot leave that complement as an
    // independent administration schedule. WITHOUT keeps its separate scope.
    if (scope === "directive") for (const daughter of [leftSynsem, rightSynsem]) {
      for (const anchor of daughter.valence.temporal?.eventAnchors ?? []) {
        if (edge.sourceRange.end <= anchor.sourceRange.start &&
            anchor.sourceRange.end <= directive.head.start &&
            !to.args.some(argument => argument.role === AdviceArgumentRole.Time && argument.span &&
              argument.span.start <= anchor.sourceRange.start && anchor.sourceRange.end <= argument.span.end))
          return null;
      }
    }
  }
  const replace = (frame: AdviceFrame) => selected.get(selectedActionOrigin(frame)) ?? frame;
  // Closing a negative directive cannot reuse a quantity already owned by a
  // distinct affirmative action. The compatible open directive daughter keeps
  // that earlier administration and its quantity separate.
  const negativeReference = (dose: HpsgSynsem["head"]["dose"]) => {
    const binding = dose?.actionBinding;
    return binding?.administration &&
      selectedActionOrigin(binding.administration) !== selectedActionOrigin(binding.frame) &&
      replace(binding.administration).polarity === AdvicePolarity.Negate &&
      replace(binding.frame).polarity !== AdvicePolarity.Negate;
  };
  if ([leftSynsem, rightSynsem].some(synsem => negativeReference(synsem.head.dose) ||
      synsem.valence.instructionAmounts?.some(value => negativeReference(value.dose)))) return null;
  const scope = (synsem: HpsgSynsem, keepCoordinations: boolean): HpsgSynsem => {
    const actions = synsem.valence.instructionActions?.map(replace);
    const negativeMethod = synsem.head.method && actions?.some(action => action.polarity === AdvicePolarity.Negate && selectedActionOwnsMethod(action, synsem.head.method!));
    const scopeDose = (dose: HpsgSynsem["head"]["dose"]) => dose?.actionBinding &&
      replace(dose.actionBinding.administration ?? dose.actionBinding.frame).polarity === AdvicePolarity.Negate
      ? { ...dose, attachmentClass: "procedure" as const } : dose;
    const scoped: HpsgSynsem = { ...synsem, head: { ...synsem.head,
      method: negativeMethod ? { ...synsem.head.method!, headClass: "procedure", doseReference: undefined } : synsem.head.method,
      dose: scopeDose(synsem.head.dose),
      route: negativeMethod && synsem.head.route ? { ...synsem.head.route, attachmentClass: "procedure" } : synsem.head.route
    }, valence: { ...synsem.valence, instructionActions: actions,
      instructionCoordinations: keepCoordinations ? coordinations : undefined,
      instructionAmounts: synsem.valence.instructionAmounts?.map(value => ({ ...value, dose: scopeDose(value.dose)! })),
      instructions: synsem.valence.instructions?.map(row => {
        if (!row.frames?.some(frame => replace(frame) !== frame)) return row;
        const frames = row.frames.map(frame => {
          const selected = replace(frame);
          return selected === frame ? frame : preserveSelectedActionOrigin(frame, { ...frame,
            polarity: selected.polarity, polaritySource: selected.polaritySource,
            force: selected.force, modality: selected.modality });
        });
        const coding = row.coding;
        if (coding?.code && composedAdviceCodingDefinition(coding.system ?? "http://snomed.info/sct", coding.code) &&
            !matchComposedAdviceCodings(frames).some(definition => definition.coding?.code === coding.code &&
              (definition.coding?.system ?? "http://snomed.info/sct") === (coding.system ?? "http://snomed.info/sct")))
          return { ...row, frames, coding: undefined, i18n: undefined,
            text: realizeAdviceFramesText(frames) ?? row.text };
        return { ...row, frames };
      })
    } };
    const originalRows = synsem.valence.instructions, scopedRows = scoped.valence.instructions;
    if (originalRows && scopedRows && synsem.valence.instructionManners?.length) {
      // A scoped row is the same lexical obligation's current carrier. Keep
      // its actual Manner owner/argument while following this one-to-one map.
      scoped.valence.instructionManners = synsem.valence.instructionManners.map(manner => {
        const index = originalRows.indexOf(manner.instruction);
        const instruction = index < 0 ? manner.instruction : scopedRows[index];
        return instruction === manner.instruction ? manner : { ...manner, instruction };
      });
    }
    return scoped;
  };
  return { left: scope(leftSynsem, true), right: scope(rightSynsem, false) };
}

/** A complete trailing complement selects the already coordinated directive.
 * This runs at its actual binary mother, after that complement has bound. */
export function completeDirectiveArguments(left: HpsgSign, right: HpsgSign, synsem: HpsgSynsem,
  sourceText?: (start: number, end: number) => string): HpsgSynsem {
  const coordinations = synsem.valence.instructionCoordinations;
  let directives = synsem.valence.instructionDirectives;
  const actions = synsem.valence.instructionActions;
  if (!directives?.length || !actions?.length) return synsem;
  let references: { index: number; frame: AdviceFrame; argument: AdviceArgument }[] | undefined;
  for (let index = 0; index < directives.length; index++) {
    const frame = actions.find(action => selectedActionOrigin(action) === selectedActionOrigin(directives![index].frame));
    if (!frame || frame.polarity === AdvicePolarity.Negate || frame.predicate.semanticClass !== "ingest" ||
        frame.args.some(argument => argument.quantity || argument.role === AdviceArgumentRole.Site ||
          argument.role === AdviceArgumentRole.Amount)) continue;
    const argument = frame.args.find(argument => !argument.relation &&
      (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
      (argument.conceptId === "product" || argument.conceptId === "medication-dose" ||
        isMedicationDosageFormConcept(argument.conceptId)));
    if (argument) (references ??= []).push({ index, frame, argument });
  }
  if (!coordinations?.length && !references?.length) return synsem;
  const consumed = new Set([...left.consumedTokenIndices, ...right.consumedTokenIndices]);
  const tokens = [...left.tokens, ...right.tokens];
  const actual = (argument: AdviceArgument) => {
    const span = argument.span;
    if (!span) return false;
    const members = tokens.filter(token => span.start <= token.sourceStart && token.sourceEnd <= span.end);
    return members.length > 0 && members[0].sourceStart === span.start &&
      members[members.length - 1].sourceEnd === span.end && members.every(token => consumed.has(token.index));
  };
  // A selected medication nominal requires its own administration head. The
  // generic instruction and bare procedural head must retain the same pending
  // directive as the complete nominal alternative until that head is selected.
  let resolvedDirectives: HpsgInstructionDirective[] | undefined;
  for (const reference of references ?? []) {
    if (!actual(reference.argument)) continue;
    const method = synsem.head.method;
    const requiredPolarity = method?.headClass === "administration" &&
      selectedActionOwnsMethod(reference.frame, method) ? undefined : AdvicePolarity.Negate;
    if (directives[reference.index].requiredPolarity === requiredPolarity) continue;
    (resolvedDirectives ??= directives.slice())[reference.index] = { ...directives[reference.index], requiredPolarity };
  }
  if (resolvedDirectives) {
    directives = resolvedDirectives;
    synsem = { ...synsem, valence: { ...synsem.valence, instructionDirectives: directives } };
  }
  if (!coordinations?.length) return synsem;
  const selected = new Map(actions.map(frame => [selectedActionOrigin(frame), frame] as const));
  const facts = new Map(directives.map(value => [selectedActionOrigin(value.frame), value] as const));
  let changed = false;
  const edges = coordinations.slice().sort((a, b) => b.sourceRange.start - a.sourceRange.start);
  for (const edge of edges) {
    const to = selected.get(selectedActionOrigin(edge.right)), from = selected.get(selectedActionOrigin(edge.left));
    const directive = facts.get(selectedActionOrigin(edge.right));
    if (!to || !from || !directive || directive.explicit || to.polaritySource !== "shared" ||
        to.polarity !== AdvicePolarity.Negate || from.polarity !== AdvicePolarity.Negate) continue;
    const qualification = to.args.filter(argument => actual(argument) && directive.head.end <= argument.span!.start && temporalArgument(argument, to))
      .map(argument => !argument.relation && argument.role !== AdviceArgumentRole.Duration &&
        (relationHasSemanticClass(to.relation, "temporal") || argument.role === AdviceArgumentRole.Time && relationHasGrammarFeature(to.relation, "timeComplement"))
        ? { ...argument, relation: to.relation } : argument);
    const origin = selectedActionOrigin(from);
    const ownTemporal = from.args.some(argument => actual(argument) && temporalArgument(argument, from) &&
      argument.span!.start >= origin.span.start && argument.span!.end <= origin.span.end);
    if (!qualification.length || ownTemporal) continue;
    const missing = qualification.filter(argument => !from.args.some(existing => existing.role === argument.role &&
      existing.span?.start === argument.span?.start && existing.span?.end === argument.span?.end &&
      existing.relation === argument.relation));
    if (!missing.length) continue;
    selected.set(selectedActionOrigin(from), preserveSelectedActionOrigin(from, { ...from, args: [...from.args, ...missing] }));
    changed = true;
  }
  let instructions = synsem.valence.instructions;
  if (sourceText) {
    const groups: AdviceFrame[][] = [];
    for (const edge of coordinations.slice().sort((a, b) => a.sourceRange.start - b.sourceRange.start)) {
      const from = selected.get(selectedActionOrigin(edge.left)), to = selected.get(selectedActionOrigin(edge.right));
      if (!from || !to || from.polarity !== AdvicePolarity.Negate || to.polarity !== AdvicePolarity.Negate ||
          to.polaritySource !== "shared") continue;
      let group = groups.find(values => values.indexOf(from) >= 0);
      if (!group) groups.push(group = [from]);
      if (group.indexOf(to) < 0) group.push(to);
    }
    for (const group of groups) {
      const first = group[0], last = group[group.length - 1];
      const root = facts.get(selectedActionOrigin(first));
      if (!root?.explicit || root.dependent) continue;
      const range = { start: selectedActionOrigin(first).span.start, end: selectedActionOrigin(last).span.end };
      const members = tokens.filter(token => range.start <= token.sourceStart && token.sourceEnd <= range.end);
      if (!members.length || members[0].sourceStart !== range.start ||
          members[members.length - 1].sourceEnd !== range.end || members.some(token => !consumed.has(token.index))) continue;
      const origins = group.map(selectedActionOrigin);
      const owned = (row: CanonicalAdditionalInstructionExpr) => row.frames?.length && row.frames.every(frame =>
        origins.indexOf(selectedActionOrigin(frame)) >= 0);
      if (instructions?.some(row => owned(row) && row.frames!.length === group.length &&
          row.frames!.every((frame, index) => frame === group[index]))) continue;
      const row: CanonicalAdditionalInstructionExpr = { text: sourceText(range.start, range.end), frames: group,
        attachment: "independent", evidence: [{ rule: "hpsg.cx.action-directive", lexicalCategory: "instruction",
          spans: [{ ...range, text: sourceText(range.start, range.end) }] }] };
      instructions = [...instructions?.filter(value => !owned(value)) ?? [], row];
      changed = true;
    }
  }
  if (!changed) return synsem;
  return { ...synsem, valence: { ...synsem.valence, instructions,
    instructionActions: actions.map(frame => selected.get(selectedActionOrigin(frame))!) } };
}
