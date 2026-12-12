import type { HpsgClauseContext } from "./rule-context";
import { hasRegisteredMedicationLexerCallbacks } from "../lexer/locale";
import { hasRegisteredMedicationSurfaceCallbacks } from "../lexer/surface-segmenter";
import { hasRegisteredAdviceCallbacks } from "../advice-locale-adapter";
import { hasRegisteredInstructionActionCallbacks, hasRegisteredMaterialQualifier } from "../instruction-action-locale-adapter";
import { hasRegisteredLocaleDetectors } from "../locale-detection";
import type { HpsgUnificationContext } from "./unification";

const nativeContexts = new WeakSet<object>();

/** Only the parser's actual context creator makes this declaration. It owns
 * the native callable dependencies and captures immutable authored input. This is
 * callable provenance, not a cache of any predicate or semantic result. */
export function nativeUnificationContext<T extends HpsgUnificationContext>(context: T): T {
  nativeContexts.add(context);
  return context;
}

export function isNativeUnificationContext(context: HpsgUnificationContext): boolean {
  return nativeContexts.has(context);
}

/** Native deduction planning may defer work only with these actual owned
 * callbacks. Registered providers retain their original per-source boundary. */
export function canPlanNativeUnification(context: HpsgUnificationContext): boolean {
  return isNativeUnificationContext(context) && nativeGrammarCallbacks();
}

/** Shared by early lexical selection and deduction. An additional lexical
 * probe may invoke detector, qualifier or realization callbacks. */
export function nativeGrammarCallbacks(): boolean {
  return !hasRegisteredAdviceCallbacks() && !hasRegisteredInstructionActionCallbacks() &&
    !hasRegisteredMaterialQualifier() && !hasRegisteredLocaleDetectors() && !hasRegisteredMedicationLexerCallbacks() &&
    !hasRegisteredMedicationSurfaceCallbacks();
}

/** Declarative dictionaries supply vocabulary to the lexical rules.
 * The actual daughters still determine construction, scope and ownership.
 * Other options may run resolvers or change interpretation outside those
 * daughters. Keep their unrestricted evaluation, including lookup order. */
export function nativeDependencyOptions(context: HpsgClauseContext): boolean {
  let vocabulary = false;
  for (const key in context.options) {
    switch (key) {
      case "locale": break;
      case "instructionActionMap": case "instructionConceptMap":
      case "siteCodeMap": case "routeMap": case "unitMap":
      case "symptomMap": case "prnReasonMap":
      case "freqMap": case "whenMap":
        vocabulary = true;
        break;
      default: return false;
    }
  }
  return !vocabulary || canPlanNativeUnification(context.deps);
}
