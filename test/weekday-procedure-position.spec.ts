import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3,
  eventClock: { MORN: "08:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const days = " in the morning and at bedtime on Tuesdays and Thursdays";
const bedtime = ", hold the bedtime dose on Tuesday.";
const morning = ", hold the morning dose on Tuesday.";

it.each([
  ["Rinse mouth" + days + bedtime, "en", "rinse_mouth", "HS"],
  ["Rinse your mouth" + days + morning, "en", "rinse_mouth", "MORN"],
  ["Rinse mouth with water" + days + bedtime, "en", "rinse_mouth", "HS"],
  ["บ้วนปากตอนเช้าและก่อนนอน วันอังคารและวันพฤหัสบดี งดยามื้อก่อนนอนวันอังคาร", "th", "rinse_mouth", "HS"],
  ["Wash hands" + days + morning, "en", "wash", "MORN"],
  ["Gargle" + days + bedtime, "en", "gargle", "HS"]
] as const)("schedules only the retained weekday positions in %s", (source, locale, action, held) => {
  const parsed = parseSig(source, { locale });
  const times = [
    held === "HS" ? "2027-01-05T08:00:00+00:00" : "2027-01-05T22:00:00+00:00",
    "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
  ];
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhirNext)]) {
    const input = structuredClone(original);
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(rows.map(r => r.excludedWeekdays)).toEqual(held === "HS" ? [undefined, ["tue"]] : [["tue"], undefined]);
    for (const row of rows) {
      expect(row.amounts?.length ?? 0).toBe(0);
      const graph = row.syntax?.instructionGraph!;
      const procedure = graph.actions[graph.primaryOwnership!.administrationActionIndex!];
      expect(procedure.predicate.lemma).toBe(action);
      if (action === "wash") {
        expect(procedure.args).toContainEqual(expect.objectContaining({
          role: "site", coding: expect.objectContaining({ code: "85562004" })
        }));
      }
    }
    expect(nextDueDoses(input, query)).toEqual(times);
    expect(nextDueDosesDetailed(input, query).map(d => d.time)).toEqual(times);
    if (action === "wash") {
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 0 });
    } else {
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(
        expect.objectContaining({ code: "missing-dose" }));
    }
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).not.toContain("the medication");
    expect(en).not.toContain("before the morning");
    expect(en).toContain("at bedtime");
    expect(th).toContain("ก่อนนอน");
    if (action === "rinse_mouth") {
      expect(en.split("Rinse mouth")).toHaveLength(3);
      expect(th.split("บ้วนปาก")).toHaveLength(3);
      expect(th).not.toContain("บ้วนปากยา");
    }
    if (source.includes("with water")) {
      expect(en.split("with water")).toHaveLength(3);
      expect(th.split("ด้วยน้ำ")).toHaveLength(3);
    }
  }
});
