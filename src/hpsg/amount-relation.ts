import { selectedActionOrigin } from "../action-origin";
import type { HpsgDaughterRelation, HpsgSign } from "./signature";
import { nativeSourceMeaning } from "./source-history";
import type { NativeUnificationSource } from "./unification-contracts";

/** In ordinary Dose unification the two scalar arguments occupy one
 * slot. Two selected Actions may instead retain their own bound Amounts.
 * Keep that correlation even when their numeric values differ. */
export function amountDaughterRelation(): HpsgDaughterRelation {
  const bound = new Map<number, { value: number }>();
  const independent = {};

  function project(sign: HpsgSign | NativeUnificationSource) {
    const meaning = nativeSourceMeaning(sign);
    // Only the retained independent Action source has no scalar Dose slot.
    if (!("valence" in meaning)) return;
    const { head, valence, cont } = meaning, dose = head.dose;
    if (dose?.value === undefined || dose.attachmentClass === "procedure" || dose.unresolvedAmount ||
        dose.clinicalQuantity || dose.divisionCount !== undefined || dose.defaulted || dose.occurrenceMaximum ||
        head.method?.headClass === "procedure" || head.method?.procedureHead || head.method?.doseReference || head.method?.requiresPreparation ||
        valence.site || valence.prn || valence.instructionCoordinations?.length ||
        valence.instructionReferences?.length || valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
        valence.opaqueInstruction || valence.instructions?.length || valence.relativeInterval || cont.regimenAdjustment ||
        cont.clinicalAdjunct || cont.condition || cont.guard ||
        cont.siteRelativeMarker || cont.sitePredicate || cont.siteRestriction) return;
    const binding = dose.actionBinding, actions = valence.instructionActions;
    // An ordinary positive Action may also project a withholding
    // reading. It cannot negate itself or the bare Amount opposite.
    if (valence.instructionWithholding?.some(hold => !hold.requiresNegation || !binding ||
        binding.frame.predicate.semanticClass !== "administration" ||
        selectedActionOrigin(hold.frame) !== selectedActionOrigin(binding.frame))) return;
    // An unowned or co-selected Time does not introduce a
    // selecting Action. Keep nested, governed and non-Time readings
    // unresolved until their actual governor can select them.
    if (cont.eventSelections?.some(event =>
        event.owner && (!binding || selectedActionOrigin(event.owner) !== selectedActionOrigin(binding.frame)) ||
        event.representation !== "schedule" || event.condition ||
        event.daughters.some(d => d.nominal.action || d.nominal.administrationRange || d.nominal.actionSynsem))) return;
    // A bare Amount supplies no Action that can select another Amount
    // by reference or by a Repeat relation.
    if (!binding) return !head.method && !actions?.length && !valence.instructionDirectives?.length
      ? dose.value : undefined;
    if (binding.preparation || binding.administration || binding.frame.predicate.semanticClass === "repeat" ||
        actions?.length &&
        (actions.length !== 1 || selectedActionOrigin(actions[0]) !== selectedActionOrigin(binding.frame))) return;
    let term = bound.get(dose.value);
    if (!term) bound.set(dose.value, term = { value: dose.value });
    return term;
  }
  function value(term: object | number): number {
    return typeof term === "number" ? term : (term as { value: number }).value;
  }
  return {
    left: project,
    right: project,
    sourceTerm: source => project(source as NativeUnificationSource),
    keys(term, _, emit) {
      emit(value(term));
      if (typeof term !== "number") emit(independent);
    },
    admits(a, b) {
      return typeof a !== "number" && typeof b !== "number" || value(a) === value(b);
    }
  };
}
