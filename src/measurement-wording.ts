import type { CourseLanguage } from "./localization";
import type { MedicationCondition } from "./types";

/** A typed measurement supplies its live operator, value and unit. The
 * language provider owns only the registered observation name. */
export function retainedMedicationMeasurementWording(
  text: string, canonical: string, comparison: string, normalized?: string
): string | undefined {
  const authored = text.trim();
  if (!authored) return undefined;
  const wording = authored.toLowerCase();
  return normalized === canonical || wording === comparison.toLowerCase() || wording === canonical.toLowerCase()
    ? undefined : authored;
}

export function measurementComparisonSuffix(condition: Extract<MedicationCondition, { kind: "measurement" }>): string {
  const operator = { gt: ">", ge: ">=", lt: "<", le: "<=", eq: "=", ne: "!=" }[condition.operation];
  return " " + operator + " " + condition.value + (condition.unit ? " " + condition.unit : "");
}

export function realizeMedicationMeasurement(
  condition: Extract<MedicationCondition, { kind: "measurement" }>,
  words?: Pick<CourseLanguage, "measurementName">,
  preserveAuthoredWording = false,
  normalized?: string
): string {
  const value = measurementComparisonSuffix(condition);
  const canonical = condition.name + value;
  const comparison = (words?.measurementName(condition.name) ?? condition.name) + value;
  const authored = preserveAuthoredWording &&
    retainedMedicationMeasurementWording(condition.text, canonical, comparison, normalized);
  return authored ? comparison + " (" + authored + ")" : comparison;
}
