import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["en", "after meals.", "PC"],
  ["en", "before use", "before"],
  ["th", "ก่อนอาหาร", "AC"],
  ["th", "หลังอาหาร.", "PC"],
  ["th", "หลังใช้", "after"]
] as const)("retains the prepared amount on the terminal %s procedure %s", (locale, time, expected) => {
  const source = locale === "en"
    ? "Pour 3 mL into the palm, mix with water, then wash the face " + time
    : "เท 3 มิลลิลิตรลงฝ่ามือ, ผสมน้ำ, แล้วล้างมือ" + time;
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const [row] = stages[0].administrations;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 3, unit: "mL" });
    expect(row.target?.text).toBe(locale === "en" ? "face" : "hand");
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "mix", "wash"]);
    expect(graph.primaryOwnership?.dose?.actionIndex).toBe(0);
    expect(graph.primaryOwnership?.administrationActionIndex).toBe(2);
    const when = row.schedule?.recurrence;
    if (expected === "before" || expected === "after") {
      expect(when?.activityTiming).toMatchObject([{ relation: expected }]);
      expect(when?.anchors).toBeUndefined();
    } else {
      expect(when?.anchors).toEqual([expected]);
      expect(when?.activityTiming).toBeUndefined();
    }
  }
});

it("keeps an independent measured application outside the terminal transfer", () => {
  const parsed = parseSig("Pour 3 mL into the palm, mix with water, then wash the face after meals and apply 1 g to the scalp");
  const rows = parsed.meta.canonical.course!.stages[0].administrations;
  expect(rows.map(row => row.target?.text)).toEqual(["face", "scalp"]);
  expect(rows.map(row => row.amounts?.[0].quantity)).toMatchObject([{ value: 3, unit: "mL" }, { value: 1, unit: "g" }]);
  expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["PC"], undefined]);
});
