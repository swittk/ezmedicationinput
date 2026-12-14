import type { AdviceFrame } from "../types";
import { selectedActionOrigin } from "./action-binding";
import { isNativeUnificationContext } from "./native-unification-context";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgDaughterRelation, HpsgSign } from "./signature";
import { selectedDirectiveClosure } from "./unification";

interface DirectiveTerm {
  /** A mixed daughter cannot have a single common origin with another head. */
  origin?: AdviceFrame;
  closed: boolean;
  preparation: boolean;
  consumer: boolean;
}

/** Ordinary adjacent unification checks every selected head against
 * every head of its sister. If one argument is open, the two nonempty
 * sets must have one common origin, unless a complete preparation can
 * still take its consumer. The concrete rule verifies that exception. */
export function directiveDaughterRelation(context: HpsgClauseContext): HpsgDaughterRelation | undefined {
  if (!isNativeUnificationContext(context.deps)) return;
  const terms = new Map<AdviceFrame | undefined, DirectiveTerm[]>();
  function project(sign: HpsgSign): DirectiveTerm | undefined {
    if (!sign.synsem.valence.instructionDirectives?.length) return;
    const { heads, closed } = selectedDirectiveClosure(sign);
    if (!heads.length) return;
    let origin: AdviceFrame | undefined = selectedActionOrigin(heads[0].frame);
    for (let i = 1; i < heads.length; i++) if (selectedActionOrigin(heads[i].frame) !== origin) {
      origin = undefined;
      break;
    }
    const head = sign.synsem.head, binding = head.dose?.actionBinding;
    const preparation = closed && !!binding?.preparation && !binding.administration;
    const consumer = !closed && !!head.method?.sourceRange;
    return intern(origin, closed, preparation, consumer);
  }
  function intern(origin: AdviceFrame | undefined, closed: boolean, preparation: boolean, consumer: boolean) {
    let forms = terms.get(origin);
    if (!forms) terms.set(origin, forms = []);
    const shape = closed ? preparation ? 3 : 2 : consumer ? 1 : 0;
    return forms[shape] ??= { origin, closed, preparation, consumer };
  }
  return {
    left: project,
    right: project,
    // The native constructor retains at least two disjoint ordered origins,
    // closed selected directives and no Dose/Method. Use this SAME term.
    sourceTerm: () => intern(undefined, true, false, false),
    keys(term, left, emit) {
      const value = term as DirectiveTerm;
      if (value.origin) emit(value.origin);
      if (value.closed) emit(0);
      if (left ? value.preparation : value.consumer) emit(1);
    },
    admits(left, right) {
      const a = left as DirectiveTerm, b = right as DirectiveTerm;
      return a.closed && b.closed || a.origin !== undefined && a.origin === b.origin ||
        a.preparation && b.consumer;
    }
  };
}
