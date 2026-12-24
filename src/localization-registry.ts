import {changeProvider} from "./native-callbacks";
import {compileMedicationClauseTemplate,type MedicationClauseTemplate} from "./locales/declared-clause";
import type { SigLocalization, SigLocalizationConfig } from "./i18n";
import {baseLanguageTag,type CourseLanguage} from "./localization";
import type { RouteCode } from "./types";
import type { formatLong as formatLongEnglish, formatShort as formatShortEnglish } from "./locales/clause/en";
import { ENGLISH_COURSE, type ENGLISH_CLAUSE_TIMING } from "./locales/course/en";
import { THAI_COURSE } from "./locales/course/th";

export interface NativeClauseRendering {
  course: CourseLanguage;
  long: typeof formatLongEnglish;
  short: typeof formatShortEnglish;
  timing: typeof ENGLISH_CLAUSE_TIMING;
  /** One selected named Event or clock, including its own civil eligibility.
   * Missing provider = retain the explicit per-recipient group display. */
  position?: (schedule:import("./types").CanonicalScheduleExpr,options?:import("./timing-summary").TimingSummaryOptions)=>string|undefined;
  dose: NonNullable<SigLocalization["formatDose"]>;
  doseUnitLabels?: SigLocalization["doseUnitLabels"];
  /** An amount without administration or per-target wording, for scoped limits. */
  quantity: NonNullable<SigLocalization["formatDose"]>;
  hasRouteWording: (route: RouteCode | undefined, display?: string) => boolean;
}
export const NATIVE_CLAUSE_RENDERING = Symbol("native-clause-rendering");
export type NativeLocalization = SigLocalization & { [NATIVE_CLAUSE_RENDERING]?: NativeClauseRendering };
export const REGISTERED_LOCALIZATIONS = new Map<string, {
  localization: SigLocalization;
  native?: NativeClauseRendering;
}>();
// An inherited regional view is valid while BOTH its exact registration and
// base registration still have the same identity. No invalidation walk or
// generation increment is required for an ordinary locale registration.
const RESOLVED_REGIONAL_LOCALIZATIONS = new Map<string, {
  exact: SigLocalization;
  base: SigLocalization;
  localization: SigLocalization;
}>();

// A declared renderer presents selected facts; its generated words do not
// replace the original directions or confer authority on a per-call override.
const normalizedPackRenderers=new WeakSet<NonNullable<SigLocalization["formatLong"]>>();
export function isPackPresentation(view:SigLocalization|undefined):boolean{
  return !!view?.formatLong&&normalizedPackRenderers.has(view.formatLong);
}
const declaredClauseLocales=new Set<string>();
export function registerSigLocalization(localization: SigLocalization): void {
  if(declaredClauseLocales.has(baseLanguageTag(localization.locale)??localization.locale.toLowerCase()))throw TypeError("This locale uses a declared medication rendering");
  installLocalization(localization);
}
export function registerDeclaredClauseRendering(locale:string,template:MedicationClauseTemplate):void{
  const render=compileMedicationClauseTemplate(template);normalizedPackRenderers.add(render);
  installLocalization({locale,formatLong:render,formatShort:render});
  declaredClauseLocales.add(locale.toLowerCase());
}
function installLocalization(localization:SigLocalization):void {
  const key = localization.locale.toLowerCase();
  const native = (localization as NativeLocalization)[NATIVE_CLAUSE_RENDERING] ?? REGISTERED_LOCALIZATIONS.get(key)?.native;
  REGISTERED_LOCALIZATIONS.set(key, { localization, native });
  // Course labels also supply original grammatical headings. Refresh only on registration.
  changeProvider();
}

// Raw chart consumers can select the stock course vocabulary without loading
// any public formatter. Its richer registration later fills the same registry.
registerSigLocalization({ locale: "en", course: ENGLISH_COURSE });
registerSigLocalization({ locale: "th", course: THAI_COURSE });

export function getRegisteredSigLocalizations(): SigLocalization[] {
  return Array.from(REGISTERED_LOCALIZATIONS.values(), entry => entry.localization);
}

/** Each regional facet overrides only its matching base-language facet.
 * Complete registrations keep their allocation-free common path; partial
 * regional compositions are refreshed lazily after explicit registration. */
export function registeredLocalization(key: string | undefined): SigLocalization | undefined {
  if (!key) return undefined;
  // A regional name for a declared base selects the same checked template;
  // an older arbitrary regional formatter is not a member of the new pack.
  const baseKey=baseLanguageTag(key);
  if(baseKey&&declaredClauseLocales.has(baseKey))return REGISTERED_LOCALIZATIONS.get(baseKey)?.localization;
  const exact = REGISTERED_LOCALIZATIONS.get(key)?.localization;
  if (exact?.formatShort && exact.formatLong && exact.course && exact.formatDose && exact.doseUnitLabels) return exact;
  const separator = key.indexOf("-");
  if (separator < 0) return exact;
  const base = REGISTERED_LOCALIZATIONS.get(key.slice(0, separator))?.localization;
  if (!exact || !base) return exact ?? base;
  const cached = RESOLVED_REGIONAL_LOCALIZATIONS.get(key);
  if (cached?.exact === exact && cached.base === base) return cached.localization;
  const resolved: NativeLocalization = {
    locale: exact.locale,
    [NATIVE_CLAUSE_RENDERING]: REGISTERED_LOCALIZATIONS.get(key)?.native ??
      (base as NativeLocalization)[NATIVE_CLAUSE_RENDERING] ?? REGISTERED_LOCALIZATIONS.get(key.slice(0, separator))?.native,
    doseUnitLabels: exact.doseUnitLabels ?? base.doseUnitLabels,
    formatDose: exact.formatDose ?? base.formatDose,
    formatShort: exact.formatShort ?? base.formatShort,
    formatLong: exact.formatLong ?? base.formatLong,
    course: exact.course ?? base.course,
  };
  RESOLVED_REGIONAL_LOCALIZATIONS.set(key, {
    exact,
    base,
    localization: resolved,
  });
  return resolved;
}

/** Native defaults belong to the registered language implementation, while
 * public format callbacks remain complete-clause overrides. */
export function registeredNativeClauseRendering(localization?: SigLocalization): NativeClauseRendering | undefined {
  const native = (localization as NativeLocalization | undefined)?.[NATIVE_CLAUSE_RENDERING];
  if (native) return native;
  const key = localization?.locale.toLowerCase();
  if (!key) return undefined;
  const exact = REGISTERED_LOCALIZATIONS.get(key)?.native;
  if (exact) return exact;
  const separator = key.indexOf("-");
  return separator < 0 ? undefined : REGISTERED_LOCALIZATIONS.get(key.slice(0, separator))?.native;
}

/** Resolve the course facet once at a public formatting boundary. Reuse the
 * existing registry and inheritance contract; no new pack registry or parser. */
export function resolveCourseLanguage(locale?: string, config?: SigLocalizationConfig,
  resolved?: SigLocalization): CourseLanguage {
  if (resolved?.course) return resolved.course;
  if (config?.course) return config.course;
  // Per-call inheritance overrides a registered base exactly as clause
  // callbacks do. The output locale tag is a label, not an inheritance veto.
  const inherited = config?.inherit ? registeredLocalization(config.inherit.toLowerCase()) : undefined;
  if (inherited?.course) return inherited.course;
  const key = (config?.locale ?? locale ?? "en").toLowerCase();
  const base = registeredLocalization(key);
  const selected = resolved ?? inherited ?? base;
  return selected?.course
    ?? registeredNativeClauseRendering(inherited)?.course
    ?? base?.course
    ?? (registeredNativeClauseRendering(resolved)
      ?? (config as NativeLocalization | undefined)?.[NATIVE_CLAUSE_RENDERING]
      ?? registeredNativeClauseRendering(base)
    )?.course ?? ENGLISH_COURSE;
}

