import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const options: ParseOptions = { instructionConceptMap: { "breakfast with milk": {
  code: "breakfast-with-milk", display: "breakfast with milk",
  aliases: ["clinic meal"], role: AdviceArgumentRole.MealState } } };
const phrase = "1 hour before or 2 hours after breakfast with milk";
const tablet = "Take 1 tablet daily; take " + phrase, cap = "Take 2 capsules at 12:00";
const q = { orderedAt: "2027-01-01T00:00Z", from: "2027-01-01T00:00Z", limit: 2,
  timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day, eventClock: { CM: "08:00" } };

function fresh<T>(value: T): T { return JSON.parse(JSON.stringify(value)); }

function four(text: string) {
  const parsed = parseSig(text, options);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(dosage => fresh(dosage));
}
function members(d: ReturnType<typeof four>[number]) {
  const course = importCanonicalCourse(d);
  const rows: typeof course.stages[number]["administrations"] = [];
  for (const stage of course.stages) rows.push(...stage.administrations);
  return rows;
}

it.each([tablet, tablet.replace(";", "."), tablet.replace("breakfast with milk", "clinic meal"),
  "กิน 1 เม็ด วันละครั้ง; กิน " + phrase
])("retains the measured cadence for review when the repeated head selects an unpositioned meal: %s", text => {
  const nominal = text.indexOf("clinic meal") >= 0 ? "clinic meal" : "breakfast with milk";
  for (const dosage of four(text)) {
    const rows = members(dosage);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(rows[0].provisionalSchedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(rows[0].choice).toBeUndefined();
    expect(nextDueDosesDetailed(dosage, q)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...q })).toThrow(expect.objectContaining({ code: "timing-required" }));
    expect(importCanonicalCourse(dosage).instruction).toBe(text);
    for (const locale of ["en", "th"] as const)
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase()
        .split("1 hour before or 2 hours after " + nominal)).toHaveLength(2);
  }
});

it.each([tablet + ". " + cap, cap + ". " + tablet])("does not give the reviewed tablet the capsule's clock: %s", text => {
  for (const dosage of four(text)) {
    const rows = members(dosage);
    expect(rows).toHaveLength(2);
    const standing = rows.find(row => row.amounts?.[0]?.quantity?.unit === "tab");
    expect(standing?.provisionalSchedule?.recurrence?.frequency).toBe(1);
    expect(standing?.schedule?.recurrence).toBeUndefined();
    expect(standing?.additionalInstructions?.some(a => a.text === phrase)).toBe(true);
    const independent = rows.find(row => row.amounts?.[0]?.quantity?.unit === "cap");
    expect(independent?.additionalInstructions?.some(a => a.text === phrase) ?? false).toBe(false);
    const due = nextDueDosesDetailed(dosage, q);
    expect(due.map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value, d.administration.amounts?.[0]?.quantity?.unit])).toEqual([
      ["2027-01-01T12:00:00+00:00", 2, "cap"],
      ["2027-01-02T12:00:00+00:00", 2, "cap"]]);
    expect(() => calculateTotalUnits({ dosage, ...q })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("does not defer the ordinary measured administration on a separate prohibition", () => {
  for (const dosage of four("Take 1 tablet daily; do not take " + phrase)) {
    const rows = members(dosage);
    expect(rows).toHaveLength(1);
    expect(rows[0].provisionalSchedule).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.frequency).toBe(1);
    expect(nextDueDosesDetailed(dosage, q).map(d => d.administration.amounts?.[0]?.quantity)).toMatchObject([
      { value: 1, unit: "tab" }, { value: 1, unit: "tab" }]);
    expect(calculateTotalUnits({ dosage, ...q })).toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});

it("executes either actually positioned breakfast displacement only after selection", () => {
  for (const dosage of four(tablet.replace(" with milk", ""))) {
    const rows = members(dosage);
    expect(rows).toHaveLength(2);
    expect(() => nextDueDosesDetailed(dosage, q)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, row] of rows.entries()) {
      const chosen = row.choice!;
      const times = nextDueDosesDetailed(dosage, { ...q, alternativeChoices: { [chosen.groupId]: chosen.branchId } });
      expect(times[0].time).toBe("2027-01-01T" + (i ? "10:00" : "07:00") + ":00+00:00");
    }
  }
});

const unpositioned = "Take 2 capsules " + phrase;
it.each([
  ["Take 1 tablet daily; " + unpositioned, "09:00"],
  [unpositioned + ". Take 1 tablet daily", "09:00"],
  ["Take 1 tablet at 12:00; " + unpositioned, "12:00"],
  [unpositioned + ". Take 1 tablet at 12:00", "12:00"],
  ["กิน 1 เม็ด วันละครั้ง; " + unpositioned, "09:00"],
  [unpositioned + ". กิน 1 เม็ด วันละครั้ง", "09:00"]
])("keeps a separately measured capsule on its own unpositioned timing: %s", (text, when) => {
  for (const dosage of four(text)) {
    const rows = members(dosage);
    expect(rows).toHaveLength(2);
    const caps = rows.find(row => row.amounts?.[0]?.quantity?.unit === "cap");
    const tabs = rows.find(row => row.amounts?.[0]?.quantity?.unit === "tab");
    expect(caps?.amounts).toMatchObject([{ quantity: { value: 2, unit: "cap" } }]);
    expect(caps?.additionalInstructions?.some(a => a.text === phrase)).toBe(true);
    expect(caps?.schedule).toBeUndefined();
    expect(caps?.provisionalSchedule).toBeUndefined();
    expect(tabs?.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(tabs?.additionalInstructions?.some(a => a.text === phrase) ?? false).toBe(false);
    expect(importCanonicalCourse(dosage).instruction).toBe(text);
    const due = nextDueDosesDetailed(dosage, q);
    expect(due.map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value, d.administration.amounts?.[0]?.quantity?.unit])).toEqual([
      ["2027-01-01T" + when + ":00+00:00", 1, "tab"], ["2027-01-02T" + when + ":00+00:00", 1, "tab"]]);
    expect(() => calculateTotalUnits({ dosage, ...q })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps two independently stated executable orders around a reviewed measured capsule", () => {
  for (const dosage of four("Take 1 tablet daily. " + unpositioned + ". Take 3 capsules at 15:00")) {
    const rows = members(dosage);
    expect(rows).toHaveLength(3);
    const due = nextDueDosesDetailed(dosage, { ...q, limit: 4 });
    expect(due.map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["09:00", 1], ["15:00", 3], ["09:00", 1], ["15:00", 3]]);
    expect(() => calculateTotalUnits({ dosage, ...q })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("does not promote a withheld quantity into a separately executable capsule", () => {
  for (const dosage of four("Take 1 tablet daily; do not take 2 capsules " + phrase)) {
    const due = nextDueDosesDetailed(dosage, q);
    expect(due.map(d => [d.administration.amounts?.[0]?.quantity?.value, d.administration.amounts?.[0]?.quantity?.unit]))
      .toEqual([[1, "tab"], [1, "tab"]]);
    expect(calculateTotalUnits({ dosage, ...q })).toMatchObject({ totalUnits: 2, unit: "tab" });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("do not take 2 capsules");
  }
});
