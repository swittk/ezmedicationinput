import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const monday = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1 };
const friday = { ...monday, from: "2027-01-08T00:00:00Z" };

it.each([
  ["Take 1 tablet at 9 pm withhold 1 tablet before 8 pm to 10 pm on Friday.", 1, "tab", true],
  ["รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์", 1, "tab", true],
  ["Take 1 tablet at 9 pm for 10 days withhold 1 tablet before 8 pm to 10 pm on Friday.", 1, "tab", true],
  ["Take 2 tablets at 9 pm withhold 1 tablet before 8 pm to 10 pm on Friday.", 2, "tab", false],
  ["Apply 1 drop in the left eye at 9 pm withhold 1 tablet before 8 pm to 10 pm on Friday.", 1, "drop", false]
] as const)("keeps the administration and separately allocated signed calendar: %s", (text, value, unit, matches) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(input));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value, unit });
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
    expect(nextDueDoses(wire, monday)).toEqual(["2027-01-04T21:00:00+00:00"]);
    if (matches) {
      expect(rows[0].conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" }, excludedWeekdays: ["fri"],
        incompleteClockWindow: true, allocationUnresolved: true });
      expect(() => nextDueDoses(wire, friday)).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    } else {
      expect(rows[0].conditionTarget).toBeUndefined();
      expect(nextDueDoses(wire, friday)).toEqual(["2027-01-08T21:00:00+00:00"]);
    }
  }
});

it.each(["and", "or"])("preserves %s between positive clocks before the signed target", connector => {
  const text = "Take 1 tablet at 9 pm " + connector + " 10 pm withhold 1 tablet before 8 pm to 10 pm on Friday.";
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
    if (connector === "and") {
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["21:00:00", "22:00:00"]]);
      expect(rows[0].choice).toBeUndefined();
    } else {
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["21:00:00"], ["22:00:00"]]);
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    }
  }
});
