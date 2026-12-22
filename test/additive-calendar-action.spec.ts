import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const monday = "2027-01-04T00:00:00Z";
const week = { from: monday, orderedAt: monday, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", HS: "21:00" }, limit: 8 };
const one = "Take 1 tablet in the morning";

function views(text: string) {
  const p = parseSig(text);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

it.each(["On Fridays also take", "Also on Fridays take", "On Fridays additionally take"])
("preserves the complete initial and additive prescription after %s", second => {
  for (const dosage of views(one + ". " + second + " 2 tablets at bedtime.")) {
    const due = nextDueDosesDetailed(dosage, week);
    const morning = due.filter(x => x.time.slice(11, 16) === "08:00");
    const evening = due.filter(x => x.time.slice(11, 16) === "21:00");
    expect(morning.map(x => x.administration.amounts?.[0].quantity.value)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(evening.map(x => [x.time, x.administration.amounts?.[0].quantity.value])).toEqual([["2027-01-08T21:00:00+00:00", 2]]);
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(9);
  }
});

it("retains both written anatomical owners instead of dosing the second site every night", () => {
  const text = "Apply 1 g to the left arm in the morning. On Fridays also apply 2 g to the right arm at bedtime.";
  for (const dosage of views(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.find(x => x.target?.text === "left arm")?.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(rows.find(x => x.target?.text === "right arm")?.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "g" });
    const due = nextDueDosesDetailed(dosage, week);
    const evening = due.filter(x => x.time.slice(11, 16) === "21:00");
    expect(evening.map(x => [x.time, x.administration.target?.text])).toEqual([["2027-01-08T21:00:00+00:00", "right arm"]]);
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(9);
  }
});

it("does not convert an authored alternative into a standing additive schedule", () => {
  for (const dosage of views(one + " or also take 2 tablets at bedtime on Fridays.")) {
    expect(() => nextDueDosesDetailed(dosage, week)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ ...week, dosage })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each(["", "also "])("preserves each source-owned Night weekday across repeated programs (%s)", adverb => {
  const source = "Take 1 tablet in the morning. On Fridays " + adverb + "take 2 tablets at bedtime. " +
    "Take 3 tablets in the morning. On Mondays " + adverb + "take 4 tablets at bedtime.";
  for (const dosage of views(source)) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.anchors,
      row.schedule?.recurrence?.dayOfWeek])).toEqual([
      [1, ["MORN"], undefined], [2, ["HS"], ["fri"]],
      [3, ["MORN"], undefined], [4, ["HS"], ["mon"]]
    ]);
  }
});
