import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { AdviceModality, AdvicePolarity, AdviceRelation } from "../src/types";

const phases = "เหน็บยา 1 เม็ด ทางช่องคลอด ก่อนนอนทุกวัน 14 วัน หลังจากนั้นเหน็บสัปดาห์ละ 2 ครั้ง วันจันทร์และพฤหัสบดี";
const original = phases + " หากลืมเหน็บยาไม่ต้องเพิ่มขนาดยาเป็นสองเท่า.";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const courses = (source: string) => {
  const parsed = parseSig(source);
  return [
    parsed.meta.canonical.course!,
    importCanonicalCourse(fresh(toFhirR5Dosages(parsed.fhir, parsed.course))),
    importCanonicalCourse(fresh(parsed.fhirNext))
  ];
};
const expectPhases = (course: ReturnType<typeof importCanonicalCourse>) => {
  expect(course.stages).toHaveLength(2);
  for (const stage of course.stages) {
    expect(stage.administrations).toHaveLength(1);
    const administration = stage.administrations[0];
    expect(administration.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(administration.route?.coding).toContainEqual(expect.objectContaining({ code: "16857009" }));
    expect(administration.method?.coding).toContainEqual(expect.objectContaining({ code: "738993004" }));
    expect(administration.asNeeded).not.toBe(true);
  }
  const initial = course.stages[0].administrations[0].schedule?.recurrence;
  const maintenance = course.stages[1].administrations[0].schedule?.recurrence;
  expect(initial).toMatchObject({
    frequency: 1, period: 1, periodUnit: "d",
    anchors: ["HS"], courseLength: { value: 14 }
  });
  expect(initial?.courseLength?.code ?? initial?.courseLength?.unit).toBe("d");
  expect(initial?.dayOfWeek).toBeUndefined();
  expect(maintenance).toMatchObject({
    frequency: 2, period: 1, periodUnit: "wk",
    anchors: ["HS"], dayOfWeek: ["mon", "thu"]
  });
  expect(maintenance?.courseLength).toBeUndefined();
};

describe("Thai insertion loading and maintenance phases", () => {
  it("inherits the omitted maintenance amount through a repeated insertion head", () => {
    for (const course of courses(phases)) expectPhases(course);
  });

  it("preserves non-requirement in the English counterpart without changing a prohibition", () => {
    for (const course of courses("Need not double the dose.")) {
      const action = course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
      expect(action).toMatchObject({ polarity: AdvicePolarity.Negate, modality: AdviceModality.Need,
        predicate: { lemma: "double" } });
      expect(formatSig(course, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/need not double/i);
    }
    const action = courses("Do not double the dose.")[0].stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
    expect(action?.polarity).toBe(AdvicePolarity.Negate);
    expect(action?.modality).toBeUndefined();
  });

  it("keeps missed-insertion no-double advice separate from both phase schedules", () => {
    for (const course of courses(original)) {
      expectPhases(course);
      const graph = course.stages[1].administrations[0].syntax?.instructionGraph;
      const doubleIndex = graph?.actions.findIndex(action => action.predicate.lemma === "double") ?? -1;
      expect(doubleIndex).toBeGreaterThanOrEqual(0);
      expect(graph?.actions[doubleIndex].polarity).toBe(AdvicePolarity.Negate);
      expect(graph?.actions[doubleIndex].modality).toBe(AdviceModality.Need);
      const condition = graph?.relations?.find(relation =>
        relation.kind === AdviceRelation.If && relation.toActionIndex === doubleIndex);
      expect(condition).toBeDefined();
      expect(condition?.condition?.text ?? condition?.text).toContain("ลืมเหน็บยา");
      expect(formatSig(course, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/need not double/i);
    }
  });
});
