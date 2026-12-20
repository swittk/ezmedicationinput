import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 1 tablet at 14:00 and 2 tablets after 20:00.", "after 20:00", false],
  ["Take 1 capsule at 14:00 or 2 capsules before 20:00.", "before 20:00", true],
  ["รับประทาน 1 เม็ด เวลา 14:00 และ 2 เม็ด ก่อน 20:00.", "ก่อน 20:00", false],
  ["รับประทาน 1 เม็ด เวลา 14:00 หรือ 2 เม็ด หลัง 20:00.", "หลัง 20:00", true]
] as const)("carries the second amount's directional clock without scheduling it exactly: %s", (source, bound, alternative) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(r => r.schedule?.recurrence?.clocks)).toEqual([["14:00:00"], undefined]);
    expect(rows.map(r => r.additionalInstructions?.map(instruction => instruction.text) ?? [])).toEqual([[], [bound]]);
    if (alternative) {
      const from = "2027-01-04T00:00:00Z";
      const query = { from, orderedAt: from, timeZone: "UTC", limit: 1 };
      expect(() => nextDueDosesDetailed(form, query))
        .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice!.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice!.branchId);
    } else {
      expect(rows[0].choice).toBeUndefined();
      expect(rows[1].choice).toBeUndefined();
    }
  }
});

it("keeps successive bounds with their own measured amounts", () => {
  const p = parseSig("Take 1 tablet at 14:00 and 2 tablets before 20:00 and 3 tablets after 22:00.");
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.clocks,
      r.additionalInstructions?.map(instruction => instruction.text)])).toEqual([
      [1, ["14:00:00"], undefined], [2, undefined, ["before 20:00"]], [3, undefined, ["after 22:00"]]
    ]);
  }
});

it.each(["and", "or"])("keeps every measured %s position with one registered Method and no repeated verb", link => {
  const parts = ["Take 1 cinder at 08:00"];
  const expected: [number, string | undefined, string | undefined][] = [[1, "08:00:00", undefined]];
  for (let i = 1; i <= 12; i++) {
    const t = String(8 + i).padStart(2, "0") + ":00";
    const relation = ["at", "before", "after"][i % 3];
    const bound = relation === "at" ? undefined : relation + " " + t;
    parts.push((i + 1) + " cinder " + relation + " " + t);
    expected.push([i + 1, bound ? undefined : t + ":00", bound]);
  }
  const p = parseSig(parts.join(" " + link + " ") + ".", { unitMap: { cinder: "tab" } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.clocks?.[0],
      r.additionalInstructions?.[0]?.text])).toEqual(expected);
    expect(rows.every(r => r.route?.text === "by mouth")).toBe(true);
    if (link === "or") {
      expect(new Set(rows.map(r => r.choice?.branchId)).size).toBe(rows.length);
      expect(rows.every(r => !!r.choice && r.choice.groupId === rows[0].choice!.groupId)).toBe(true);
    } else expect(rows.every(r => !r.choice)).toBe(true);
  }
});
