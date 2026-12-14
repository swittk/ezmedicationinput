import { expect, it } from "vitest";
import { formatSig, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 1 tablet.", "en", "1 tab PO"],
  ["Take 2 tablets.", "en", "2 tab PO"],
  ["กิน 2 เม็ด.", "th", "2 tab PO"]
] as const)("retains the Action's selected adjacent Amount: %s", (source, locale, short) => {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const view of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext])
    expect(formatSig(view, "short", { locale: "en", realizationMode: "normalized" })).toBe(short);
});
