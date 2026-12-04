import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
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


describe("original English insertion phases with independent safety advice", () => {
  it("keeps maintenance weekdays outside the following sentence's prohibition", () => {
    const source = "Insert 1 tablet vaginally every night for 2 weeks then twice weekly on Monday and Thursday. ห้ามรับประทาน หากมีเลือดออกผิดปกติทางช่องคลอดให้ปรึกษาแพทย์.";
    for (const course of courses(source)) {
      const before = JSON.stringify(course);
      expect(course.stages).toHaveLength(2);
      const initial = course.stages[0].administrations[0];
      const maintenance = course.stages[1].administrations[0];
      expect(initial.method?.coding).toContainEqual(expect.objectContaining({ code: "738993004" }));
      for (const administration of [initial, maintenance]) {
        expect(administration.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        expect(administration.route?.coding).toContainEqual(expect.objectContaining({ code: "16857009" }));
        expect(administration.asNeeded).not.toBe(true);
        expect(administration.condition).toBeUndefined();
      }
      expect(initial.schedule?.recurrence).toMatchObject({
        anchors: ["NIGHT"], period: 1, periodUnit: "d", courseLength: { value: 2 }
      });
      expect(initial.schedule?.recurrence?.dayOfWeek).toBeUndefined();
      expect(maintenance.schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: "wk", dayOfWeek: ["mon", "thu"]
      });
      expect(maintenance.schedule?.recurrence?.courseLength).toBeUndefined();
      const graph = maintenance.syntax?.instructionGraph!;
      const prohibition = graph.actions.find(action => action.polarity === AdvicePolarity.Negate)!;
      expect(prohibition.predicate.lemma).toBe("take");
      expect(prohibition.args.some(argument => argument.role === "time")).toBe(false);
      const consult = graph.actions.findIndex(action => action.predicate.lemma === "consult");
      expect(graph.relations.find(relation => relation.kind === AdviceRelation.If && relation.toActionIndex === consult)?.condition)
        .toMatchObject({ role: "condition", coding: { code: "301822002" } });
      const en = formatSig(course, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/Insert 1 tablet vaginally twice weekly at night on Monday and Thursday/i);
      expect(en).not.toMatch(/except Monday|do not take on Monday|[ก-๙]/iu);
      const due = nextDueDoses(course, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 18 });
      expect(due.some(value => value.startsWith("2027-01-04"))).toBe(true);
      expect(due.some(value => value.startsWith("2027-01-18"))).toBe(true);
      expect(due.some(value => value.startsWith("2027-01-21"))).toBe(true);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(course)).toBe(before);
    }
  });
});
