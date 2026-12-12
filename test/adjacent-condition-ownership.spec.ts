import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function checkConditions(source: string, names: string[], codes: string[], negatives: number[], count = 1) {
  const p = parseSig(source);
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const course = importCanonicalCourse(structuredClone(input));
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(count);
    for (const member of members) {
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(names);
      expect(graph.actions.map(action => action.polarity)).toEqual(
        names.map((_, index) => negatives.includes(index) ? "negate" : undefined));
      expect(graph.relations?.filter(relation => relation.kind === "if")).toMatchObject(
        codes.map((code, toActionIndex) => ({ toActionIndex, condition: { coding: { code } } })));
    }
  }
}

const dizzy = "404640003", rash = "271807003", drowsy = "79519003";

it("keeps the rash condition on the call and only dizziness on the hold in both weekday choices", () => {
  checkConditions("Take 1 tablet twice daily on Tuesdays or Thursdays. Hold the morning dose on Tuesday if dizzy and call your doctor if rash occurs.",
    ["hold", "call"], [dizzy, rash], [], 2);
  checkConditions("รับประทาน 1 เม็ด วันละ 2 ครั้ง วันอังคารหรือวันพฤหัสบดี งดยามื้อเช้าวันอังคารถ้าเวียนศีรษะและโทรหาแพทย์ถ้ามีผื่น",
    ["withhold-administration", "call"], [dizzy, rash], [], 2);
});

it("keeps a separately guarded follow-up affirmative and an explicit prohibition negative", () => {
  for (const source of ["Do not drive if dizzy and call your doctor if rash occurs.",
    "ห้ามขับรถถ้าเวียนศีรษะและโทรหาแพทย์ถ้ามีผื่น"]) {
    checkConditions(source, ["drive", "call"], [dizzy, rash], [0]);
  }
  checkConditions("Do not drive if dizzy and do not call your doctor if rash occurs.",
    ["drive", "call"], [dizzy, rash], [0, 1]);
});

it("preserves a shared prohibition with either a shared condition or independent conditions", () => {
  checkConditions("Do not drink alcohol if dizzy and drive if drowsy.",
    ["drink", "drive"], [dizzy, drowsy], [0, 1]);
  checkConditions("Do not drink alcohol and drive if drowsy.",
    ["drink", "drive"], [drowsy, drowsy], [0, 1]);
});

it("retains independent predicates on two positive conjuncts and on repeated disjunctive heads", () => {
  checkConditions("Call your doctor if rash occurs and consult your pharmacist if dizzy.",
    ["call", "consult"], [rash, dizzy], []);
  checkConditions("Call your doctor if dizzy or call the clinic if rash occurs.",
    ["call", "call"], [dizzy, rash], []);
});
