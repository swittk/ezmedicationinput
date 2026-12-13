import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const period = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  durationValue: 28, durationUnit: FhirPeriodUnit.Day, limit: 2
};

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhirNext.renderedInstruction).toBe(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(view => JSON.parse(JSON.stringify(view)));
}

it("selects one civil midnight on the authored weekday", () => {
  for (const source of ["Take 1 tablet on Monday at midnight.", "กิน 1 เม็ด ทุกวันจันทร์ตอนเที่ยงคืน"]) {
    for (const dosage of views(source)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence).toMatchObject({ clocks: ["00:00:00"], dayOfWeek: ["mon"] });
      expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(nextDueDoses(dosage, period)).toEqual(["2027-01-04T00:00:00+00:00", "2027-01-11T00:00:00+00:00"]);
      expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  }
});

it("retains noon as an event and midnight as a separate clock alternative", () => {
  for (const dosage of views("Take 1 tablet every other Monday at noon or midnight.")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["00:00:00"]);
    for (let i = 0; i < rows.length; i++) {
      const choice = rows[i].choice!, hour = i ? "00" : "12";
      const selected = { ...period, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(dosage, selected)).toEqual([4, 18].map(day =>
        "2027-01-" + (day < 10 ? "0" : "") + day + "T" + hour + ":00:00+00:00"));
      expect(calculateTotalUnits({ ...selected, dosage })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  }
});

it("keeps a framed clock interval distinct from two administrations", () => {
  for (const [tail, start, end] of [
    ["between noon and midnight", "12:00:00", "00:00:00"],
    ["from midnight to noon", "00:00:00", "12:00:00"]
  ]) for (const view of views("Take 1 tablet " + tail + ".")) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const recurrence = rows[0].schedule?.recurrence;
    expect(recurrence?.clockWindow).toMatchObject({ start, end });
    expect(recurrence?.clocks).toBeUndefined();
    expect(recurrence?.anchors).toBeUndefined();
  }
});

it("keeps a meal or relative time distinct from an exact time and respects Thai word boundaries", () => {
  for (const text of ["Take 1 tablet with the midnight meal.", "Take 1 tablet before midnight.",
    "Take 1 tablet after midnight.", "กิน 1 เม็ด ก่อนเที่ยงคืน"]) {
    const p = parseSig(text);
    expect(p.fhir[0].timing?.repeat?.timeOfDay).toBeUndefined();
  }
  expect(parseSig("กิน 1 เม็ด ตอนเที่ยง").fhir[0].timing?.repeat?.when).toEqual(["NOON"]);
  expect(parseSig("กิน 1 เม็ด ตอนเที่ยงและกลางคืน").fhir[0].timing?.repeat?.when).toEqual(["NOON", "NIGHT"]);
});
