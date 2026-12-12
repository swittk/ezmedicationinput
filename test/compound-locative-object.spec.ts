import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("retains the complete sink name under the prohibition without a second handwashing command", () => {
  const source = "ห้ามล้างอุปกรณ์ทายาในอ่างล้างมือ";
  const parsed = parseSig(source);
  const json = (input: unknown) => JSON.parse(JSON.stringify(input));
  for (const input of [parsed.meta.canonical.course!, json(parsed.fhir),
    json(toFhirR5Dosages(parsed.fhir, parsed.course)), json(parsed.fhirNext)]) {
    const course = importCanonicalCourse(input);
    const administrations = course.stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    const actions = administrations[0].syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    expect(actions?.[0]).toMatchObject({
      predicate: { lemma: "wash" }, polarity: "negate",
      args: [{ text: "อุปกรณ์ทายา" }, { role: "object", relation: "in", text: "อ่างล้างมือ" }]
    });
    expect(administrations[0].target).toBeUndefined();
    expect(administrations[0].schedule?.recurrence).toBeUndefined();
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(source);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("Do not wash applicator in อ่างล้างมือ");
  }
});

it("preserves a real clock and a separate overt command after the location", () => {
  const timed = parseSig("Wash applicator at 08:00");
  expect(timed.meta.canonical.clauses[0].instructionGraph?.actions[0].args)
    .toContainEqual(expect.objectContaining({ role: "time", normalized: "08:00:00" }));
  for (const link of ["; ", " แล้ว"]) {
    const split = parseSig("ห้ามล้างอุปกรณ์ทายาในอ่าง" + link + "ล้างมือ");
    expect(split.longText).toContain("Do not wash applicator in อ่าง. Wash the hand.");
  }
});
