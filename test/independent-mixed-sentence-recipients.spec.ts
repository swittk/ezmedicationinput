import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const first = "Take 1 tablet at 14:00 and take 2 tablets at 15:00 or take 3 tablets at 16:00.";
const second = "Take 4 tablets at 20:00 and take 5 tablets at 21:00 or take 6 tablets at 22:00.";
const prefix = "Take 6 tablets at 06:00. At 08:00, do not crush or chew. ";
const suffix = " Take 7 tablets at 12:00.";
const cases = [
  { name: "two independent choices", text: first + " " + second, warnings: [] },
  { name: "one signed scope", text: prefix + first + " " + second + suffix, warnings: ["08"] },
  { name: "two distinct signed scopes", warnings: ["08", "09"],
    text: prefix + first + " At 09:00, do not crush or chew. " + second + suffix },
  { name: "Thai signed scope", warnings: ["08"],
    text: "รับประทาน 6 เม็ดเวลา 06:00. เวลา 08:00, ห้ามบดหรือเคี้ยว. " +
      "รับประทาน 1 เม็ดเวลา 14:00 และรับประทาน 2 เม็ดเวลา 15:00 หรือรับประทาน 3 เม็ดเวลา 16:00. " +
      "รับประทาน 4 เม็ดเวลา 20:00 และรับประทาน 5 เม็ดเวลา 21:00 หรือรับประทาน 6 เม็ดเวลา 22:00. รับประทาน 7 เม็ดเวลา 12:00." }
];

it.each(cases)("keeps each measured AND/OR sentence local with $name", ({ text, warnings }) => {
  const result = parseSig(text);
  expect(result.meta.leftoverText).toBeFalsy();
  const outer = warnings.length > 0, offset = outer ? 1 : 0;
  const doses = outer ? [6, 1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6];
  const hours = outer ? ["06", "14", "15", "16", "20", "21", "22", "12"] : ["14", "15", "16", "20", "21", "22"];
  for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const wire = JSON.parse(JSON.stringify(form));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts[0].quantity)).toEqual(doses.map(value => expect.objectContaining({ value, unit: "tab" })));
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual(hours.map(hour => [hour + ":00:00"]));
    const a = rows[offset].choice!, b = rows[offset + 3].choice!;
    expect(a.groupId).not.toBe(b.groupId);
    for (const [i, row] of rows.entries()) {
      const local = i - offset;
      const group = local < 0 || local >= 6 ? undefined : local < 3 ? a : b;
      expect(row.choice?.groupId).toBe(group?.groupId);
      expect(row.choice?.nested).toBeUndefined();
      if (group) expect(row.choice!.branchId === group.branchId).toBe(local % 3 !== 2);
      const time = group && warnings[Math.floor(local / 3)];
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)]) ?? []).toEqual(
        time ? [["crush", "negate", [time + ":00:00"]], ["chew", "negate", [time + ":00:00"]]] : []);
    }
    const day = "2027-01-04", from = day + "T00:00:00Z";
    for (const j of [0, 2]) for (const k of [0, 2]) {
      const due = nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 10, alternativeChoices: {
        [a.groupId]: rows[offset + j].choice!.branchId, [b.groupId]: rows[offset + 3 + k].choice!.branchId
      } });
      const expected = [...(outer ? ["06", "12"] : []), ...(j ? ["16"] : ["14", "15"]), ...(k ? ["22"] : ["20", "21"])];
      expect(due.filter(t => t.startsWith(day))).toEqual(expected.map(t => day + "T" + t + ":00:00+00:00"));
    }
  }
}, 60000);
