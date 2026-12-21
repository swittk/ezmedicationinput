import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function collect<T>(arrays: readonly (readonly T[])[]): T[] {
  const all: T[] = [];
  for (const rows of arrays) for (const row of rows) all.push(row);
  return all;
}

it.each([
  ["en", "If pain, give 1 tablet or give 2 tablets. If fever, give 3 tablets and give 4 tablets.", "pain", "fever"],
  ["th", "ถ้าปวดให้กิน 1 เม็ดหรือกิน 2 เม็ด. ถ้ามีไข้ให้กิน 3 เม็ดและกิน 4 เม็ด.", "ปวด", "มีไข้"]
] as const)("keeps a local indication and an actual choice on their own measured group in %s", (locale, text, a, b) => {
  const parsed = parseSig(text, { locale });
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const rows = collect(course.stages.map(s => s.administrations));
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2, 3, 4]);
    expect(rows.map(row => row.asNeeded)).toEqual([true, true, true, true]);
    const [first, second, third, fourth] = rows.map(row => row.choice);
    expect(first?.groupId).toBeTruthy();
    expect(second?.groupId).toBe(first?.groupId);
    expect(second?.branchId).not.toBe(first?.branchId);
    expect([third, fourth]).toEqual([undefined, undefined]);
  }
  for (const rows of [parsed.fhir, collect(parsed.fhirNext.step?.map(step => step.component ?? []) ?? [])])
    expect(rows.map(r => r.asNeededFor?.map(reason => reason.text))).toEqual([[a], [a], [b], [b]]);
});

it("retains every independent fronted comparison on the actual headless amounts without a written separator", () => {
  const groups = ["If SBP < 90, take 1 tablet every morning and 2 tablets every evening",
    "If pulse < 60, take 3 tablets at noon and 4 tablets at bedtime"];
  const parsed = parseSig([groups[0], groups[1], groups[0], groups[1]].join(" "));
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const rows = collect(course.stages.map(s => s.administrations));
    expect(rows.map(row => [row.amounts?.[0].quantity?.value, row.predicate?.kind === "measurement" && row.predicate.name,
      row.schedule?.recurrence?.anchors?.[0]])).toEqual([
      [1, "sbp", "MORN"], [2, "sbp", "EVE"], [3, "pulse", "NOON"], [4, "pulse", "HS"],
      [1, "sbp", "MORN"], [2, "sbp", "EVE"], [3, "pulse", "NOON"], [4, "pulse", "HS"]
    ]);
  }
});

it("does not distribute a different explicitly local indication", () => {
  const p = parseSig("If pain, give 1 tablet and give 2 tablets if fever");
  for (const rows of [p.fhir, collect(p.fhirNext.step?.map(step => step.component ?? []) ?? [])])
    expect(rows.map(r => r.asNeededFor?.map(reason => reason.text))).toEqual([["pain"], ["fever"]]);
});
