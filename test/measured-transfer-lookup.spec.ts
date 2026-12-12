import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, parseSig, parseSigAsync, toFhirR5Dosages } from "../src";

const source = "Pour 3 mL into a cup; apply to the wound twice daily";
const order = [["cup", 17, 20], ["wound", 35, 40]];
const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));

it.each(["sync", "async"])("resolves the vessel before the target on one measured application (%s)", async kind => {
  const seen: [string, number, number][] = [];
  const resolve = (request: { text: string; range?: { start: number; end: number } }) => {
    seen.push([request.text, request.range!.start, request.range!.end]);
    return { text: "clinical " + request.text, coding: { system: "urn:clinic", code: request.text } };
  };
  const result = kind === "sync" ? parseSig(source, { siteCodeResolvers: resolve })
    : await parseSigAsync(source, { siteCodeResolvers: async request => resolve(request) });
  expect(seen).toEqual(order);
  const from = "2027-01-04T00:00:00Z";
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const dosage = fresh(view), before = JSON.stringify(dosage);
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.coding?.[0]).toMatchObject({ code: "wound", system: "urn:clinic" });
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "mL" });
    expect(calculateTotalUnits({ dosage, from, orderedAt: from, timeZone: "UTC",
      durationValue: 7, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 42, unit: "mL" });
    expect(JSON.stringify(dosage)).toBe(before);
  }
});

it("shares the provisional request with the suggestion provider and stops on its rejection", async () => {
  const failure = new Error("destination lookup failed");
  const requests: object[] = [];
  const query = parseSigAsync(source, {
    siteCodeResolvers: async request => { requests.push(request); return undefined; },
    siteCodeSuggestionResolvers: async request => {
      expect(request).toBe(requests[0]);
      expect(request.text).toBe("cup");
      throw failure;
    }
  });
  await expect(query).rejects.toBe(failure);
  expect(requests).toHaveLength(1);
});
