import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-04T00:00:00Z";
const interval = { from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day,
  eventClock: { HS: "22:15" }, limit: 4 };

function views(source: string, locale: ParseOptions["locale"]) {
  const parsed = parseSig(source, { locale });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(value => structuredClone(value));
}

it.each([
  ["Pour 2 mL into your palm and do not rub it into your scalp before bed.", "en", "rub", "and"],
  ["Pour 2 mL into your palm and do not rub into your scalp before bed.", "en", "rub", "and"],
  ["Pour 2 mL into your palm and do not apply it to the scalp before bed.", "en", "apply", "and"],
  ["เทยา 2 มิลลิลิตรลงบนฝ่ามือ และห้ามถูยานี้เข้าที่หนังศีรษะก่อนนอน.", "th", "rub", "และ"]
] as const)("retains the authored preparation and independent prohibition in %s", (source, locale, method, conjunction) => {
  for (const dosage of views(source, locale)) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const row = members[0], graph = row.syntax?.instructionGraph;
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(graph?.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["pour", undefined], [method, "negate"]]);
    expect(graph?.actions[1].args.map(a => a.role)).toEqual(method === "apply" ? ["object", "site", "time"] : ["site", "time"]);
    expect(graph?.connectorSpans?.find(span => span.text === conjunction)).toMatchObject({
      coordination: "conjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1, explicitRight: true }
    });
    expect(nextDueDosesDetailed(dosage, interval)).toEqual([]);
    expect(() => calculateTotalUnits({ ...interval, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("leaves an authored positive recipient and a separate standing medication executable", () => {
  for (const dosage of views("Pour 2 mL into the palm. Apply to scalp before bed.", "en")) {
    expect(nextDueDosesDetailed(dosage, { ...interval, limit: 2 }).map(e => [e.time.slice(11, 16), e.administration.amounts?.[0]?.quantity.value]))
      .toEqual([["22:15", 2], ["22:15", 2]]);
    expect(calculateTotalUnits({ ...interval, dosage }).totalUnits).toBe(4);
  }
  for (const dosage of views("Take 1 tablet at 08:00. Pour 2 mL into your palm and do not apply it to the scalp before bed.", "en")) {
    expect(nextDueDosesDetailed(dosage, { ...interval, limit: 2 }).map(e => [e.time.slice(11, 16), e.administration.amounts?.[0]?.quantity.value]))
      .toEqual([["08:00", 1], ["08:00", 1]]);
  }
});
