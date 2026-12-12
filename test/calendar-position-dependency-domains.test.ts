import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("Independent scheduled positions keep their exact day/time agreement", () => {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const codes = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const cases = [
    { field: "when", authored: ["in the morning", "at bedtime", "in the evening", "at noon", "in the morning", "at bedtime", "in the evening"], expected: ["MORN", "HS", "EVE", "NOON", "MORN", "HS", "EVE"] },
    { field: "timeOfDay", authored: ["at 08:00", "at 22:00", "at 18:00", "at 12:00", "at 08:00", "at 22:00", "at 18:00"], expected: ["08:00:00", "22:00:00", "18:00:00", "12:00:00", "08:00:00", "22:00:00", "18:00:00"] }
  ] as const;
  for (const c of cases) it(`keeps each ${c.field} associated with its own weekday`, () => {
    const text = "Take 1 tablet " + days.map((d, i) => `${c.authored[i]} on ${d}`).join(" and ") + ".";
    const result = parseSig(text, { locale: "en" });
    expect(result.fhir.map(r => r.timing?.repeat?.dayOfWeek)).toEqual(codes.map(d => [d]));
    expect(result.fhir.map(r => r.timing?.repeat?.[c.field])).toEqual(c.expected.map(time => [time]));
    expect(result.fhir.map(r => r.doseAndRate?.[0].doseQuantity?.value)).toEqual(days.map(() => 1));
  });
  it("retains a single choice group containing all seven explicitly alternative clocks", () => {
    const clock = cases[1];
    const text = "Take 1 tablet " + days.map((d, i) => `${clock.authored[i]} on ${d}`).join(" or ") + ".";
    const result = parseSig(text, { locale: "en" });
    const members = result.meta.canonical!.course!.stages[0].administrations;
    expect(members).toHaveLength(7);
    expect(members.every(m => m.choice && m.choice.groupId === members[0].choice?.groupId)).toBe(true);
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(7);
    expect(result.fhir.map(r => r.timing?.repeat?.dayOfWeek)).toEqual(codes.map(d => [d]));
    expect(result.fhir.map(r => r.timing?.repeat?.timeOfDay)).toEqual(clock.expected.map(t => [t]));
  });
  it("retains the second weekday in a list of comma-delimited complete positions", () => {
    const clock = cases[1];
    const text = "Take 1 tablet " + days.map((d, i) => `${clock.authored[i]} on ${d}`).join(", ") + ".";
    const result = parseSig(text, { locale: "en" });
    expect(result.fhir.map(r => r.timing?.repeat?.dayOfWeek)).toEqual(codes.map(d => [d]));
    expect(result.fhir.map(r => r.timing?.repeat?.timeOfDay)).toEqual(clock.expected.map(t => [t]));
    expect(result.meta.canonical!.course!.stages[0].administrations.every(m => !m.choice)).toBe(true);
  });
});

it("closes the terminal boundary after authored mixed day and clock positions", () => {
  for (const ending of [",", ";", ".", ""]) {
    const result = parseSig("Take 2 capsules on Tuesday at 07:00 and at bedtime on Friday" + ending);
    expect(result.fhir.map(row => [row.timing?.repeat?.dayOfWeek, row.timing?.repeat?.timeOfDay,
      row.timing?.repeat?.when, row.doseAndRate?.[0].doseQuantity?.value])).toEqual([
      [["tue"], ["07:00:00"], undefined, 2], [["fri"], undefined, ["HS"], 2]
    ]);
  }
});
