import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const configured: ParseOptions = { instructionActionMap: { retake: {
  code: "review", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration", acceptsAmount: true, definesDose: false
} } };

const cases: ReadonlyArray<{ source: string; amounts: number[]; text: string; options?: ParseOptions }> = [
  { source: "Take 2 tablets now, repeat 2 blood tests daily as needed then take 3 tablets every morning",
    amounts: [2, 3], text: "as needed" },
  { source: "Take 1 tablet now, retake 2 tablets daily PRN for pain then take 3 tablets every morning",
    amounts: [1, 3], text: "PRN for pain", options: configured },
  { source: "กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ วันละครั้ง PRN แล้วกิน 2 เม็ด ทุกเช้า",
    amounts: [1, 2], text: "PRN" }
];

it.each(cases)("keeps the local procedure and later authored dose separate: $source", ({ source, amounts, text, options }) => {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const canonical = parsed.meta.canonical.course!;
  for (const wire of [canonical, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const initial = stages[0].administrations[0], later = stages[1].administrations[0];
    expect([initial.amounts?.[0].quantity?.value, later.amounts?.[0].quantity?.value]).toEqual(amounts);
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.syntax?.instructionGraph?.actions).toHaveLength(1);
    expect(initial.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({ role: "manner", text }));
    expect(initial.asNeeded).toBeFalsy();
    expect(later.asNeeded).toBeFalsy();
    expect(later.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
  }
});
