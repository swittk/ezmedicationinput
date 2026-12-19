import { selectedActionOrigin } from "../action-origin";
import type { AdviceFrame } from "../types";
import { isNativeUnificationContext } from "./native-unification-context";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgDaughterRelation, HpsgSign } from "./signature";
import { selectedDirectiveClosure, type NativeUnificationSource } from "./unification";
import { nativeSourceMeaning, sourceFirst, SourceCursor } from "./source-history";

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
  function project(sign: HpsgSign | NativeUnificationSource): DirectiveTerm | undefined {
    const meaning = nativeSourceMeaning(sign);
    if (!("valence" in meaning)) {
      // Both retained operations keep one selected Directive per distinct
      // Action origin. A marked single Action retains that exact origin;
      // multiple Actions cannot have one common origin. Neither operation
      // leaves an open preparation or Method consumer obligation.
      const heads = "procedure" in meaning ? meaning.procedure.directives : meaning.directives;
      const first = sourceFirst(heads);
      if (!first) return;
      return intern(heads.length === 1 ? selectedActionOrigin(first.frame) : undefined, true, false, false);
    }
    if (!meaning.valence.instructionDirectives?.length) return;
    const { heads, closed } = selectedDirectiveClosure(sign);
    const cursor = new SourceCursor(heads), first = cursor.next();
    if (!first) return;
    let origin: AdviceFrame | undefined = selectedActionOrigin(first.frame);
    for (let next = cursor.next(); next !== undefined; next = cursor.next()) {
      if (selectedActionOrigin(next.frame) === origin) continue;
      origin = undefined;
      break;
    }
    const head = meaning.head, binding = head.dose?.actionBinding;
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
    sourceTerm: value => project(value as NativeUnificationSource),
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
