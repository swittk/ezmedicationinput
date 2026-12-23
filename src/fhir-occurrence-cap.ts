import type {CanonicalOccurrenceCapExpr,FhirR6TimingRepeat,FhirPeriodUnit,FhirR6Extension} from "./types";
export const TIMING_OCCURRENCE_CAP_EXTENSION_URL = "urn:ezmedicationinput:StructureDefinition:medication-timing-occurrence-cap";
export function buildOccurrenceCapExtension(cap: CanonicalOccurrenceCapExpr) {
  return {
    url: TIMING_OCCURRENCE_CAP_EXTENSION_URL,
    extension: [
      { url: "max", valueInteger: cap.max },
      {
        url: "period",
        valueQuantity: {
          value: cap.period,
          unit: cap.periodUnit,
          system: "http://unitsofmeasure.org",
          code: cap.periodUnit
        }
      }
    ]
  };
}

export function getTimingOccurrenceCap(
  repeat: FhirR6TimingRepeat | undefined
): CanonicalOccurrenceCapExpr | undefined {
  const extension = repeat?.extension?.find(
    (candidate) => candidate.url === TIMING_OCCURRENCE_CAP_EXTENSION_URL
  );
  return extension && readOccurrenceCapExtension(extension);
}
export function readOccurrenceCapExtension(extension:FhirR6Extension): CanonicalOccurrenceCapExpr|undefined {
  const child = (url: string) => extension.extension?.find((candidate) => candidate.url === url);
  const max = child("max")?.valueInteger;
  const periodQuantity = child("period")?.valueQuantity;
  const period = periodQuantity?.value;
  const periodUnit = periodQuantity?.code ?? periodQuantity?.unit;
  if (
    typeof max !== "number" || !Number.isInteger(max) || max < 1 ||
    typeof period !== "number" || !Number.isFinite(period) || period <= 0 ||
    !periodUnit
  ) return undefined;
  const mappedUnit = periodUnit as FhirPeriodUnit;
  if (["s", "min", "h", "d", "wk", "mo", "a"].indexOf(mappedUnit) < 0) return undefined;
  return { max, period, periodUnit: mappedUnit };
}

