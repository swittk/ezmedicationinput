import {
  DEFAULT_UNIT_BY_NORMALIZED_FORM,
  DEFAULT_UNIT_SYNONYMS,
  DOSE_UNIT_TERMINOLOGY,
  DOSE_UNIT_BY_UCUM_CODE,
  getRegisteredUnitAliases,
  HOUSEHOLD_VOLUME_UNITS,
  KNOWN_DOSAGE_FORMS_TO_DOSE,
  stripUcumAnnotations
} from "./maps";
import { FhirPeriodUnit } from "./types";
import type {
  DoseUnitApproximation,
  DoseUnitKind,
  DoseUnitSemantics,
  DoseUnitTerminologyEntry,
  FhirR6Quantity,
  MedicationContext,
  ParseOptions
} from "./types";
import { MASS_UNITS, VOLUME_UNITS, getUnitCategory } from "./utils/units";

const HOUSEHOLD_VOLUME_UNIT_SET = new Set(
  HOUSEHOLD_VOLUME_UNITS.map((unit) => unit.toLowerCase())
);
const MASS_DISPENSED_SEMISOLID_DOSAGE_FORMS = new Set([
  "cream",
  "ointment",
  "gel",
  "paste",
  "cutaneous paste",
  "vaginal cream",
  "vaginal gel",
  "oral gel",
  "oral paste",
  "oromucosal gel",
  "oromucosal paste",
  "dental gel",
  "dental paste",
  "gingival gel",
  "nasal gel",
  "eye gel",
  "eye ointment"
]);

const DOSE_UNIT_TERMINOLOGY_BY_KEY = new Map<string, (typeof DOSE_UNIT_TERMINOLOGY)[number]>();
// Plain unit strings accept case-insensitive aliases; coded FHIR quantities
// still validate UCUM case in getDoseQuantityUnit before using this lookup.
const DOSE_UNIT_BY_NORMALIZED_CODE = new Map(
  [...DOSE_UNIT_BY_UCUM_CODE].map(([code, entry]) => [code.toLowerCase(), entry])
);
const DISCRETE_UNIT_KINDS = new Set<DoseUnitKind>([
  "biologic_unit",
  "counted_presentation",
  "device_actuation",
  "product_specific_amount",
  "length_of_product"
]);

for (const entry of DOSE_UNIT_TERMINOLOGY) {
  const keys = [entry.unit, ...getRegisteredUnitAliases(entry)];
  for (const key of keys) {
    const normalized = normalizeUnitKey(key);
    if (normalized) {
      DOSE_UNIT_TERMINOLOGY_BY_KEY.set(normalized, entry);
    }
  }
}

export function normalizeUnit(token: string, options?: ParseOptions): string | undefined {
  const key = token.trim().toLowerCase();
  const override = enforceHouseholdUnitPolicy(options?.unitMap?.[key], options);
  if (override) {
    return override;
  }
  const defaultUnit = enforceHouseholdUnitPolicy(
    DEFAULT_UNIT_SYNONYMS[key],
    options
  );
  if (defaultUnit) {
    return defaultUnit;
  }
  const terminologyEntry = getLexicalDoseUnitEntry(token);
  const terminologyUnit = terminologyEntry?.parseAsDose === false
    ? undefined
    : terminologyEntry?.unit;
  const policyCheckedTerminologyUnit = enforceHouseholdUnitPolicy(terminologyUnit, options);
  if (policyCheckedTerminologyUnit) {
    return policyCheckedTerminologyUnit;
  }
  return undefined;
}

function normalizeUnitKey(unit: string | undefined): string | undefined {
  const normalized = unit?.trim();
  return normalized ? normalized.toLowerCase() : undefined;
}

function unitApproximationOverride(
  unit: string,
  context?: MedicationContext | null
): DoseUnitApproximation | undefined {
  const entries = context?.unitApproximationMap;
  if (!entries) {
    return undefined;
  }
  const unitKey = normalizeUnitKey(unit);
  for (const candidateUnit in entries) {
    if (!Object.prototype.hasOwnProperty.call(entries, candidateUnit)) {
      continue;
    }
    const approximation = entries[candidateUnit];
    if (normalizeUnitKey(candidateUnit) === unitKey) {
      return approximation;
    }
  }
  return undefined;
}

function normalizeDosageFormKey(form: string | undefined): string | undefined {
  const normalized = form?.trim().toLowerCase();
  if (!normalized) {
    return undefined;
  }
  return KNOWN_DOSAGE_FORMS_TO_DOSE[normalized] ?? normalized;
}

function getPreferredMassApproximationUnit(
  context?: MedicationContext | null
): string | undefined {
  const normalizedDosageForm = normalizeDosageFormKey(context?.dosageForm);
  if (
    !normalizedDosageForm ||
    !MASS_DISPENSED_SEMISOLID_DOSAGE_FORMS.has(normalizedDosageForm)
  ) {
    return undefined;
  }

  const containerUnit = context?.containerUnit?.trim();
  if (containerUnit && getUnitCategory(containerUnit) === "mass") {
    return containerUnit;
  }

  const defaultUnit = normalizedDosageForm
    ? DEFAULT_UNIT_BY_NORMALIZED_FORM[normalizedDosageForm]
    : undefined;
  return defaultUnit && getUnitCategory(defaultUnit) === "mass" ? defaultUnit : undefined;
}

function bridgeApproximationToMassDispensedTopical(
  approximation: DoseUnitApproximation,
  context?: MedicationContext | null
): DoseUnitApproximation {
  const preferredMassUnit = getPreferredMassApproximationUnit(context);
  if (!preferredMassUnit || getUnitCategory(approximation.unit) !== "volume") {
    return approximation;
  }

  const sourceVolumeFactor = VOLUME_UNITS[approximation.unit.toLowerCase()];
  const targetMassFactor = MASS_UNITS[preferredMassUnit.toLowerCase()];
  if (!sourceVolumeFactor || !targetMassFactor) {
    return approximation;
  }

  const valueMl = approximation.value * sourceVolumeFactor;
  const valueG = valueMl;
  const convertedValue = (valueG * MASS_UNITS.g) / targetMassFactor;
  const bridgeBasis =
    "Mass-dispensed semisolid topical default bridge assumes 1 mL approximately equals 1 g unless a product-specific override is provided";

  return {
    ...approximation,
    value: convertedValue,
    unit: preferredMassUnit,
    basis: approximation.basis
      ? `${approximation.basis}; ${bridgeBasis}`
      : bridgeBasis
  };
}

function getLexicalDoseUnitEntry(unit: string | undefined) {
  if (!unit) return undefined;
  const direct = DOSE_UNIT_TERMINOLOGY_BY_KEY.get(unit);
  if (direct) return direct;
  const key = normalizeUnitKey(unit);
  return DOSE_UNIT_TERMINOLOGY_BY_KEY.get(key ?? "") ??
    DOSE_UNIT_TERMINOLOGY_BY_KEY.get(normalizeUnitKey(DEFAULT_UNIT_SYNONYMS[key ?? ""]) ?? "");
}

export function getDoseUnitTerminologyEntry(unit: string | undefined): DoseUnitTerminologyEntry | undefined {
  if (!unit) return undefined;
  // Case-sensitive UCUM code identity is preferred over permissive lexical aliases.
  const entry = DOSE_UNIT_BY_UCUM_CODE.get(unit.trim()) ?? getLexicalDoseUnitEntry(unit) ??
    DOSE_UNIT_BY_NORMALIZED_CODE.get(normalizeUnitKey(unit) ?? "");
  return entry?.semanticUnit ? getLexicalDoseUnitEntry(entry.semanticUnit) : entry;
}

export function getDoseUnitKind(unit: string | undefined): DoseUnitKind | undefined {
  return getDoseUnitTerminologyEntry(unit)?.kind;
}

/** The registered symbol for a measuring unit authored in another script
 * ("หน่วยปลายนิ้ว" is FTU). A counted dose form is a word and stays as written. */
export function registeredUnitSymbol(unit: string | undefined): string | undefined {
  if (!unit || /[a-z%]/iu.test(unit)) return undefined;
  const kind = getDoseUnitKind(unit);
  return kind && kind !== "counted_presentation" ? normalizeUnit(unit) : undefined;
}

export function getDoseUnitApproximation(
  unit: string | undefined,
  context?: MedicationContext | null
): DoseUnitApproximation | undefined {
  if (!unit) {
    return undefined;
  }
  const terminologyEntry = getDoseUnitTerminologyEntry(unit);
  if (!context) return terminologyEntry?.approximateQuantity;
  const override = unitApproximationOverride(unit, context) ??
    unitApproximationOverride(terminologyEntry?.unit ?? "", context);
  if (override) {
    return override;
  }
  const approximation = terminologyEntry?.approximateQuantity;
  if (!approximation) {
    return undefined;
  }
  return bridgeApproximationToMassDispensedTopical(approximation, context);
}

export function getDoseUnitSemantics(
  unit: string | undefined,
  context?: MedicationContext | null
): DoseUnitSemantics | undefined {
  if (!unit) {
    return undefined;
  }
  const terminologyEntry = getDoseUnitTerminologyEntry(unit);
  if (!terminologyEntry) {
    return undefined;
  }
  return {
    unit: terminologyEntry.unit,
    kind: terminologyEntry.kind,
    parseAsDose: terminologyEntry.parseAsDose,
    approximateQuantity: getDoseUnitApproximation(unit, context)
  };
}

export function listDoseUnitTerminology(): DoseUnitTerminologyEntry[] {
  return DOSE_UNIT_TERMINOLOGY.map((entry) => {
    const aliases = getRegisteredUnitAliases(entry);
    return {
      unit: entry.unit,
      kind: entry.kind,
      aliases: aliases.length ? aliases : undefined,
      parseAsDose: entry.parseAsDose,
      approximateQuantity: entry.approximateQuantity
        ? { ...entry.approximateQuantity }
        : undefined
    };
  });
}

export function enforceHouseholdUnitPolicy(
  unit: string | undefined,
  options?: ParseOptions
): string | undefined {
  if (
    unit &&
    options?.allowHouseholdVolumeUnits === false &&
    HOUSEHOLD_VOLUME_UNIT_SET.has(unit.toLowerCase())
  ) {
    return undefined;
  }
  return unit;
}

export function isDiscreteUnit(unit: string): boolean {
  if (!unit) {
    return false;
  }
  const semantics = getDoseUnitSemantics(unit);
  return Boolean(semantics && DISCRETE_UNIT_KINDS.has(semantics.kind));
}

/** Interpret a quantity's time unit without changing its authored representation. */
export function getQuantityDurationUnit(
  quantity: Pick<FhirR6Quantity, "code" | "unit" | "system" | "_system"> | undefined
): FhirPeriodUnit | undefined {
  // A local or metadata-only system is not the legacy bare-code shorthand.
  // Preserve the authored quantity when its code's time dimension is unknown.
  if (quantity?.code && (quantity.system
    ? quantity.system !== "http://unitsofmeasure.org" : quantity._system)) return undefined;
  let candidate = quantity?.code
    ? stripUcumAnnotations(quantity.code.trim(), true)
    : quantity?.unit?.trim();
  // Preserve the existing parenthesized plain-label fallback separately from
  // coded UCUM annotation semantics.
  if (!quantity?.code && candidate?.startsWith("(") && candidate.endsWith(")"))
    candidate = candidate.replace(/^\(([^()]+)\)$/u, "$1");
  // Explicit UCUM codes are case-sensitive (S is conductance; s is time).
  // Uncoded labels and the supported systemless shorthand remain permissive.
  if (!quantity?.code || !quantity.system) candidate = candidate?.toLowerCase();
  switch (candidate) {
    case "s":
    case "sec":
    case "second":
    case "seconds":
      return FhirPeriodUnit.Second;
    case "min":
    case "mins":
    case "minute":
    case "minutes":
      return FhirPeriodUnit.Minute;
    case "h":
    case "hr":
    case "hrs":
    case "hour":
    case "hours":
      return FhirPeriodUnit.Hour;
    case "d":
    case "day":
    case "days":
      return FhirPeriodUnit.Day;
    case "wk":
    case "wks":
    case "week":
    case "weeks":
      return FhirPeriodUnit.Week;
    case "mo":
    case "month":
    case "months":
      return FhirPeriodUnit.Month;
    case "a":
    case "yr":
    case "yrs":
    case "year":
    case "years":
      return FhirPeriodUnit.Year;
    default:
      return undefined;
  }
}
