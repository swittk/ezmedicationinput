import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

function views(text: string, locale: "en" | "th" = "en") {
  const parsed = parseSig(text, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(raw => importCanonicalCourse(JSON.parse(JSON.stringify(raw))));
}

const ordered = "Rub into the arm, then rinse the arm once daily as needed";
const start = "2027-01-04T00:00:00Z";

it("holds Thursday bedtime on the capsules alone after an optional ordered procedure", () => {
  const text = ordered + "; Take 3 capsules in the morning and at bedtime on Tuesdays and Thursdays, " +
    "hold the bedtime dose on Thursday.";
  for (const course of views(text)) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(3);
    const [procedure, morning, night] = rows;
    expect(procedure.target?.text).toBe("arm");
    expect(procedure.asNeeded).toBe(true);
    expect(procedure.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["rub", "rinse"]);
    expect(procedure.schedule?.recurrence?.anchors).toBeUndefined();
    expect(procedure.excludedWeekdays).toBeUndefined();
    expect(morning.excludedWeekdays).toBeUndefined();
    expect(night.excludedWeekdays).toEqual(["thu"]);
    for (const dose of [morning, night]) {
      expect(dose.amounts?.[0].quantity).toMatchObject({ value: 3, unit: "cap" });
      expect(dose.asNeeded).toBeFalsy();
      expect(dose.target).toBeUndefined();
    }
    const week = nextDueDosesDetailed(course, { from: start, orderedAt: start, timeZone: "UTC",
      eventClock: { MORN: "08:00", HS: "22:00" }, limit: 20 }).filter(point => point.time < "2027-01-11");
    expect(week.filter(point => point.asNeeded)).toHaveLength(7);
    expect(week.filter(point => !point.asNeeded).map(point => point.time.slice(8, 16)))
      .toEqual(["05T08:00", "05T22:00", "07T08:00"]);
  }
});

it.each([",", "."])("keeps both authored clocks on the following dose across %s", delimiter => {
  for (const course of views(ordered + delimiter + " Take 3 capsules at 07:30 and at 19:45.")) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const [procedure, dose] = rows;
    expect(procedure.schedule?.recurrence?.frequency).toBe(1);
    expect(procedure.schedule?.recurrence?.clocks).toBeUndefined();
    expect(procedure.amounts?.length ?? 0).toBe(0);
    expect(procedure.asNeeded).toBe(true);
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.schedule?.recurrence?.clocks).toEqual(["07:30:00", "19:45:00"]);
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 3, unit: "cap" });
  }
});

it("keeps an optional Thai hand wash outside the five-day tablet course", () => {
  for (const course of views("ล้างมือ ทุกวัน PRN, กิน 1 เม็ด ทุกวัน เป็นเวลา 5 วัน.", "th")) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const [hands, tablet] = rows;
    expect(hands.asNeeded).toBe(true);
    expect(hands.amounts?.length ?? 0).toBe(0);
    expect(hands.schedule?.recurrence?.frequency).toBe(1);
    expect(hands.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(tablet.asNeeded).toBeFalsy();
    expect(tablet.amounts?.[0].quantity.value).toBe(1);
    expect(tablet.schedule?.recurrence?.courseLength?.value).toBe(5);
  }
});

it("keeps an untimed hand wash with the one bedtime dose", () => {
  for (const course of views("Wash hands, then Take 2 capsules at bedtime.")) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toContain("wash");
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
});
