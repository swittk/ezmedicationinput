import { AdviceArgumentRole, type AdviceArgument } from "./types";

/** Exact standard timing identities shared by native compilation and wire
 * projection. Local codes remain text unless this vocabulary recognizes them. */
/** Lexical shorthand selects clinic clock defaults; the typed repeat owns its cadence. */
export const SIG_TIMING_SHORTHAND_SYSTEM = "urn:ezmedicationinput:CodeSystem:timing-shorthand";
export const FHIR_GTS_TIMING_SYSTEM = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
export const FHIR_GTS_TIMING_CODES = new Set([
  "BID", "TID", "QID", "AM", "PM", "QD", "QOD",
  "Q1H", "Q2H", "Q3H", "Q4H", "Q6H", "Q8H",
  "BED", "WK", "MO"
]);

/** Only a selected calendar recurrence, not an incidental clock. */
export function isCadenceArgument(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Time && Boolean(argument.authoredPhrase ||
    argument.coding?.system === FHIR_GTS_TIMING_SYSTEM && argument.coding?.code &&
      FHIR_GTS_TIMING_CODES.has(argument.coding.code) ||
    argument.quantity && (argument.normalized === "recurrence-interval" ||
      argument.normalized?.startsWith("frequency/")));
}

export type TimingCodingIdentity = { system?: string; _system?: unknown; code?: string };
/** An absent namespace allows shorthand; an explicitly unknown namespace does not. */
export function hasStandardTimingSystem(coding: TimingCodingIdentity | undefined): boolean {
  return Boolean(coding && (coding.system === FHIR_GTS_TIMING_SYSTEM ||
    coding.system === undefined && coding._system === undefined));
}
/** Supported standard identity for coding selection and wire projection. */
export function isStandardTimingCoding(coding: TimingCodingIdentity | undefined): boolean {
  return Boolean(coding?.code && hasStandardTimingSystem(coding) &&
    FHIR_GTS_TIMING_CODES.has(coding.code.toUpperCase()));
}

