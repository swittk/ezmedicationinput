import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function administrations(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      return rows[0];
    });
}

it.each([
  ["Wash hands with soap for 30 seconds then apply 1 g daily", "hands", "soap", 30, "s", 1],
  ["ล้างมือด้วยสบู่ 30 วินาที แล้วทา 1 กรัม วันละครั้ง", "มือ", "สบู่", 30, "s", 1],
  ["Wash the wound with saline for 5 minutes then apply 1 g daily", "the wound", "saline", 5, "min", 1],
  ["ล้างแผลด้วยน้ำเกลือ 5 นาที แล้วทา 1 กรัม วันละ 2 ครั้ง", "แผล", "น้ำเกลือ", 5, "min", 2],
  ["Wash hands with soap for 30 seconds. Apply 1 g daily.", "hands", "soap", 30, "s", 1],
  ["ทา 1 กรัม วันละครั้ง และล้างมือด้วยสบู่ 30 วินาที", "มือ", "สบู่", 30, "s", 1],
] as const)("keeps the material and elapsed time on the same care step in %s", (source, site, medium, value, unit, frequency) => {
  for (const row of administrations(source)) {
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "g" } }]);
    expect(row.method?.text).toBe("Apply");
    expect(row.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [
      { role: "site", text: site }, { role: "substance", relation: "with", text: medium },
      { role: "duration", quantity: { value, unit } }
    ] }]);
    for (const arg of actions![0].args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
  }
});

it.each(["and", "then", "."])("keeps the tablet as the single measured host before %s", link => {
  const source = "Take 1 tablet daily" + (link === "." ? ". Wash" : ` ${link} wash`) + " hands with soap for 30 seconds";
  for (const row of administrations(source)) {
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(row.schedule?.recurrence?.frequency).toBe(1);
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" },
      args: [{ role: "site" }, { text: "soap" }, { quantity: { value: 30, unit: "s" } }] }]);
  }
});

it("keeps the elapsed range on the hands and the measured application on the wound", () => {
  for (const row of administrations("Wash hands with soap for 20-30 seconds then apply 1 g to the wound daily")) {
    expect(row.target?.text).toBe("wound");
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "g" } }]);
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ args: [
      { text: "hands" }, { text: "soap" }, { quantity: { range: { low: 20, high: 30 }, unit: "s" } }
    ] }]);
  }
});

it("retains the prohibition and local duration without creating an amount", () => {
  for (const row of administrations("Do not wash hands with soap for 30 seconds")) {
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ polarity: "negate",
      args: [{ text: "hands" }, { text: "soap" }, { quantity: { value: 30, unit: "s" } }] }]);
  }
});
