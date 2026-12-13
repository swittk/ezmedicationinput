import type { ParseOptions } from "../types";
import { nativeDatePolicy } from "../date-interpretation";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgUnificationContext } from "./unification";

const nativeContexts = new WeakSet<object>();

/** Only a context constructed by the parser carries its complete typed
 * dependencies. Its curated language pack is stable for this operation. */
export function nativeUnificationContext<T extends HpsgUnificationContext>(context: T): T {
  nativeContexts.add(context);
  return context;
}

export function isNativeUnificationContext(context: HpsgUnificationContext): boolean {
  return nativeContexts.has(context);
}

/** A registered vocabulary participates in the same deductions as a built-in
 * one. Sharing is local to the operation and must include its typed inputs. */
export const canPlanNativeUnification = isNativeUnificationContext;

/** An inventory built without configuration can only serve the stock
 * lexical cache. Configured charts keep their own vocabulary and date
 * policy. Coding and suggestion resolvers run on selected requests. */
export function nativeDependencyOptions(context: HpsgClauseContext, mode: "native" | "stock" = "native"): boolean {
  let configured = false;
  for (const field in context.options) {
    const key = field as keyof ParseOptions;
    switch (key) {
      case "locale": break;
      case "datePolicy":
        if (mode === "stock" || !nativeDatePolicy(context.options.datePolicy)) return false;
        configured = true;
        break;
      case "i18n":
        if (mode === "stock") return false;
        for (const field in context.options.i18n)
          if (field !== "locale" && field !== "inherit" && field !== "doseUnitLabels") return false;
        configured = true;
        break;
      case "instructionActionMap": case "instructionConceptMap":
      case "siteCodeMap": case "routeMap": case "unitMap":
      case "symptomMap": case "prnReasonMap":
      case "freqMap": case "whenMap":
      case "siteCodeSelections": case "prnReasonSelections":
      case "siteCodeResolvers": case "siteCodeSuggestionResolvers":
      case "prnReasonResolvers": case "prnReasonSuggestionResolvers":
      case "bodySitePostcoordination": case "enableMealDashSyntax":
      case "context": case "eventClock": case "allowDiscouraged":
      case "assumeSingleDiscreteDose": case "allowHouseholdVolumeUnits":
      case "smartMealExpansion": case "smartMealExpansionScope": case "twoPerDayPair":
      case "realizationMode": case "groupMealTimingsByRelation":
      case "includeTimesPerDaySummary": case "sitePlacement": case "pairedSiteWording":
        configured = true;
        break;
      default:
        // Classify every declared ParseOptions key above.
        key satisfies never;
        break;
    }
  }
  return !configured || mode !== "stock" && canPlanNativeUnification(context.deps);
}
