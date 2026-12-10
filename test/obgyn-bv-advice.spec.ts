import { describe, expect, it } from "vitest";
import {
  formatSig, importCanonicalCourse, parseInstructionGraphExtension, parseSig,
  projectCanonicalCourse, toFhirR5Dosages
} from "../src";
import { AdviceArgumentRole, AdviceModality, AdvicePolarity, AdviceRelation } from "../src/types";

const bv = "Insert 5 g vaginally at bedtime for 7 days. ใช้กระบอกสอดยา งดมีเพศสัมพันธ์ระหว่างการรักษา ห้ามสวนล้างช่องคลอด ยาอาจทำให้ถุงยางอนามัยชนิดลาเท็กซ์เสื่อมสภาพ.";
const cream = "Apply a thin layer twice daily for 7 days. ทาบริเวณปากช่องคลอดและอวัยวะเพศภายนอกที่มีอาการคัน ห้ามทาเข้าไปในช่องคลอด ล้างมือก่อนและหลังใช้ยา.";
const primary = "Insert 5 g vaginally at bedtime for 7 days. ";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!,
  fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
  fresh(parsed.fhirNext)
];

describe("original BV counseling and external-cream terminology", () => {
  it("retains the original dose and each independent BV precaution in all public views", () => {
    const parsed = parseSig(bv);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 5, unit: "g" });
    expect(clause.route?.code).toBe("16857009");
    expect(clause.schedule).toMatchObject({ when: ["HS"], duration: 7, durationUnit: "d" });
    expect(clause.clinicalAdjuncts?.condition).toBeUndefined();
    for (const input of views(parsed)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "g" });
      const projection = projectCanonicalCourse(course);
      const graph = parseInstructionGraphExtension(projection.fhirNext.step[0].component[0].extension)!;
      expect(graph.sourceText).toBe(bv);
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["use", "avoid", "douche", "cause"]);
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: "vaginal-applicator",
        coding: expect.objectContaining({ code: "336660008" })
      }));
      expect(graph.actions[1].args).toEqual([
        expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "intercourse" }),
        expect.objectContaining({
          role: AdviceArgumentRole.Activity, conceptId: "treatment-course-activity", relation: AdviceRelation.During
        })
      ]);
      expect(graph.actions[1].args[0].relation).toBeUndefined();
      expect(graph.actions[2].polarity).toBe(AdvicePolarity.Negate);
      expect(graph.actions[2].args).toEqual([expect.objectContaining({
        role: AdviceArgumentRole.Site, coding: expect.objectContaining({ code: "76784001" })
      })]);
      expect(graph.actions[2].sourceText).toBe("ห้ามสวนล้างช่องคลอด");
      expect(graph.actions[3].sourceText).toBe("ยาอาจทำให้ถุงยางอนามัยชนิดลาเท็กซ์เสื่อมสภาพ");
      expect(graph.actions[3].modality).toBe(AdviceModality.May);
      expect(graph.actions[3].args).toEqual([expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: "latex-condom-deterioration",
        components: [
          expect.objectContaining({ coding: expect.objectContaining({ code: "390772001" }) }),
          expect.objectContaining({ coding: expect.objectContaining({ code: "706507009" }) })
        ]
      })]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Insert 5 g vaginally at bedtime for 7 days");
      expect(en).toContain("Use vaginal applicator");
      expect(en).toContain("Avoid intercourse during treatment");
      expect(en).toMatch(/Do not douche (?:the )?vagina/);
      expect(en).toContain("May cause deterioration of latex condoms");
      expect(en).not.toContain("Avoid during intercourse");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("กระบอกสอดยา");
      expect(th).toContain("งดมีเพศสัมพันธ์ระหว่างการรักษา");
      expect(th).toContain("ห้ามสวนล้างช่องคลอด");
      expect(th).toContain("ถุงยางอนามัยชนิดลาเท็กซ์");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses the same During owner for a provider-declared event, preserving a separate elapsed duration", () => {
    const parsed = parseSig(primary + "Avoid intercourse during a clinic review.", {
      instructionConceptMap: {
        "a clinic review": { code: "clinic-review", role: AdviceArgumentRole.Activity, display: "a clinic review" }
      }
    });
    const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions.find(x => x.predicate.lemma === "avoid")!;
    expect(action.args).toEqual([
      expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "intercourse" }),
      expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "clinic-review", relation: AdviceRelation.During })
    ]);
    expect(formatSig(parsed.fhirNext, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("Avoid intercourse during a clinic review");
    const elapsed = parseSig(primary + "Avoid intercourse for 2 days.");
    const other = elapsed.meta.canonical.clauses[0].instructionGraph!.actions.find(x => x.predicate.lemma === "avoid")!;
    expect(other.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration, quantity: { value: 2, unit: "d" }
    }));
    expect(elapsed.meta.canonical.clauses[0].schedule).toMatchObject({ duration: 7, durationUnit: "d" });
  });

  it("keeps a following medication-subject warning out of an adjacent ordinary site argument", () => {
    const parsed = parseSig(primary + "Do not wash the hand medication may cause nausea.");
    const actions = parsed.meta.canonical.clauses[0].instructionGraph!.actions;
    const wash = actions.find(x => x.predicate.lemma === "wash")!;
    const effect = actions.find(x => x.predicate.lemma === "cause")!;
    expect(wash.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Site, coding: expect.objectContaining({ code: "85562004" })
    }));
    expect(wash.sourceText).toBe("Do not wash the hand");
    expect(effect.sourceText).toBe("medication may cause nausea");
    expect(effect.modality).toBe(AdviceModality.May);
    expect(effect.args[0].text).toBe("nausea");
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 5, unit: "g" });
    const object = parseSig(primary + "Avoid medication for 2 days.");
    const nominal = object.meta.canonical.clauses[0].instructionGraph!.actions.find(x => x.predicate.lemma === "avoid")!;
    expect(nominal.sourceText).toBe("Avoid medication for 2 days");
    expect(nominal.args).toContainEqual(expect.objectContaining({ conceptId: "product" }));
    expect(nominal.modality).toBeUndefined();
  });

  it("adds precise vaginal-opening terminology without changing the external cream's allocation", () => {
    const parsed = parseSig(cream);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", duration: 7, durationUnit: "d" });
    expect(clause.administrationTargetGroup?.targets.map(target => target.coding?.code))
      .toEqual(["181446000", "362207005"]);
    expect(clause.dose?.value).toBeUndefined();
    for (const input of views(parsed)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations).toHaveLength(2);
      expect(course.stages).toHaveLength(1);
      for (const member of course.stages[0].administrations) {
        expect(member.amounts?.length ?? 0).toBe(0);
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      }
      const projection = projectCanonicalCourse(course);
      const graph = parseInstructionGraphExtension(projection.fhirNext.step[0].component[0].extension);
      expect(graph?.sourceText).toBe(cream);
      expect(graph?.actions.map(action => [action.predicate.lemma, action.polarity]))
        .toEqual([["apply", AdvicePolarity.Negate], ["wash", undefined]]);
      expect(graph?.actions[1].args.map(arg => arg.relation))
        .toEqual([undefined, AdviceRelation.Before, AdviceRelation.After]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("to the vaginal opening");
      expect(en).toContain("external genitalia where itchy");
      expect(en.match(/apply a thin layer/gi)).toHaveLength(2);
      expect(en.match(/do not apply into the vagina/gi)).toHaveLength(1);
      expect(en.match(/wash the hand before use and after use/gi)).toHaveLength(1);
      expect(en).not.toMatch(/[ก-๙]/u);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.match(/ล้างมือ/g)).toHaveLength(1);
      expect(th.match(/ห้ามทาเข้าไปในช่องคลอด/g)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains both recipients across a subsequent prohibition", () => {
    const parsed = parseSig("Apply a thin layer twice daily for 7 days. Apply to the arm and leg. Do not swallow.");
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations.map(member => member.schedule?.recurrence?.frequency)).toEqual([2, 2]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/do not swallow/gi)).toHaveLength(1);
    }
  });

  it("keeps an independently scheduled recipient separate and retains standalone affected area", () => {
    const prefix = "Apply a thin layer twice daily for 7 days. ";
    const separate = parseSig(prefix + "Apply to the left arm once daily");
    expect(separate.meta.canonical.clauses.map(c => c.schedule?.frequency)).toEqual([2, 1]);
    expect(separate.meta.canonical.clauses[0].site).toBeUndefined();
    expect(parseSig("ทาที่มีอาการ").meta.canonical.clauses[0].site?.text).toBe("affected area");
  });
});
