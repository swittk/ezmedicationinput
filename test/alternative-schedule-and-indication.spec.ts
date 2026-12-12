import { expect, it } from "vitest";
import { AdviceArgumentRole, evaluateMedicationCondition, EventTiming, importCanonicalCourse,
  nextDueDoses, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

it.each([
  ["If pulse < 60, take 1 tablet at noon or as needed", "pulse", "noon", true],
  ["ถ้าชีพจรต่ำกว่า 60 ให้กิน 1 เม็ดตอนเที่ยงหรือวันละครั้ง", "ชีพจร", "ตอนเที่ยง", false]
] as const)("keeps only the first Action's noon argument in %s", (source, name, time, prn) => {
  const sign = parseClauseSign(source)!;
  expect(sign.synsem.cont.utterance!.members.map(member =>
    member.synsem.valence.instructionActions?.[0].args.filter(arg =>
      arg.role === AdviceArgumentRole.Time).map(arg => arg.text))).toEqual([[time], []]);
  const result = parseSig(source);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBeTruthy();
    expect(members[1].choice?.groupId).toBe(members[0].choice!.groupId);
    expect(members[1].choice?.branchId).not.toBe(members[0].choice!.branchId);
    for (const [index, member] of members.entries()) {
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.predicate).toMatchObject({ name, operation: "lt", value: 60 });
      expect(Boolean(member.asNeeded)).toBe(index === 1 && prn);
      const choice = member.choice!;
      for (const value of [59, 60]) {
        const at = index === 0 ? "12:15" : prn ? undefined : "07:30";
        const start = "2027-01-04T00:00:00Z";
        expect(nextDueDoses(input, { orderedAt: start, from: start, timeZone: "UTC", limit: 1,
          eventClock: { [EventTiming.Noon]: "12:15" },
          frequencyDefaults: { byFrequency: { "freq:1/d": ["07:30"] } },
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: condition => evaluateMedicationCondition(condition, { [name]: value })
        })).toEqual(value < 60 && at ? ["2027-01-04T" + at + ":00+00:00"] : []);
      }
    }
  }
});

it.each([
  ["If dizzy, take 1 tablet at noon or as needed", "dizziness"],
  ["ถ้าปวดให้กิน 1 เม็ดวันละครั้งหรือเมื่อจำเป็น", "ปวด"]
])("retains the fronted reason on both Times in %s", (source, reason) => {
  const result = parseSig(source);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members.map(m => m.syntax?.prn?.reason?.text)).toEqual([reason, reason]);
    expect(members.map(m => m.asNeeded)).toEqual([true, true]);
    expect(members[1].schedule?.recurrence).toBeUndefined();
  }
});

it("ends the choice before the independently guarded morning administration", () => {
  const result = parseSig("If pulse is below 55 bpm, take 1 tablet daily or as needed; " +
    "If systolic BP exceeds 160 mmHg, take 2 tablets each morning");
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 1, 2]);
    expect(members.map(m => m.predicate)).toMatchObject([
      { name: "pulse", operation: "lt", value: 55 }, { name: "pulse", operation: "lt", value: 55 },
      { name: "sbp", operation: "gt", value: 160 }
    ]);
    expect(members.map(m => Boolean(m.asNeeded))).toEqual([false, true, false]);
    expect(members[2].choice).toBeUndefined();
  }
});
