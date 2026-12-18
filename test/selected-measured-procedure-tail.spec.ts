import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

test.each([
  { text: "Swish 10 mL twice daily for 30 seconds then spit", treatment: "swish", dose: 10 },
  { text: "Rinse mouth 15 mL twice daily for 30 seconds after inhaling 2 puffs 7 pm, then spit out", treatment: "rinse_mouth", dose: 15, reference: "inhale" },
  { text: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที หลังสูด 2 พัฟ เวลา 19.00 น. แล้วบ้วนทิ้ง", treatment: "swish", dose: 10, reference: "inhale" },
])("keeps the following procedure on the authored measured action: $text", ({ text, treatment, dose, reference }) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: dose, unit: "mL" });
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(reference ? [treatment, reference, "spit"] : [treatment, "spit"]);
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: reference ? 2 : 1 }));
  }
});

test("does not fold an independently measured successor into the procedure owner", () => {
  const parsed = parseSig("Swish 10 mL twice daily for 30 seconds then take 1 tablet");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity?.value, row.amounts?.[0].quantity?.unit])).toEqual([[10, "mL"], [1, "tab"]]);
  }
});
