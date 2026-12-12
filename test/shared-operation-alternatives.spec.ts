import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it("keeps mixing and rinsing outside the application choice and preserves a separate morning use", () => {
  const source = "เท 2 มล. ลงบนฝ่ามือ ผสมน้ำ แล้วล้างด้วยน้ำสะอาดและทาที่แผลหรือทาที่หนังศีรษะ ใช้ตอนเช้า";
  const parsed = parseSig(source);
  const saved = JSON.stringify(parsed);
  const full = toFhirR5Dosages(JSON.parse(JSON.stringify(parsed.fhir)), parsed.course);
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, full]) {
    const input = JSON.parse(JSON.stringify(view));
    const before = JSON.stringify(input);
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.target?.text)).toEqual([undefined, "wound", "scalp", undefined]);
    expect(rows.map(row => row.amounts?.length ?? 0)).toEqual([1, 0, 0, 0]);
    expect(rows[0].syntax!.instructionGraph!.actions.map(a => a.predicate.lemma)).toEqual(["pour", "mix", "rinse"]);
    expect(rows.map(row => !!row.choice)).toEqual([false, true, true, false]);
    expect(rows[1].choice!.groupId).toBe(rows[2].choice!.groupId);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
    for (const row of [rows[1], rows[2]]) {
      const { groupId, branchId } = row.choice!;
      expect(nextDueDoses(input, {
        alternativeChoices: { [groupId]: branchId }, orderedAt: "2027-01-04T00:00:00Z",
        from: "2027-01-04T00:00:00Z", timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 2
      })).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    }
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(parsed)).toBe(saved);
});
