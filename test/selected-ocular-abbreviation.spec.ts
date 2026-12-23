import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

describe("selected ocular abbreviation beside advice", () => {
  it.each([
    "หยอด OU วันละครั้ง HS if irritation consult doctor",
    "Instill OU daily at bedtime if irritation consult doctor",
    "Instill OU daily at bedtime; if irritation consult doctor"
  ])("retains the selected bilateral site before separate advice: %s", source => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.site?.coding).toContainEqual(expect.objectContaining({ code: "40638003" }));
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "54485002" }));
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", when: ["HS"] });
      expect(row.doseAndRate).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
      const graphs = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []));
      const graph = graphs.find(value => value.actions.some(action => action.predicate.lemma === "consult"));
      const consultIndex = graph?.actions.findIndex(action => action.predicate.lemma === "consult");
      expect(consultIndex).toBeGreaterThanOrEqual(0);
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: consultIndex,
        condition: expect.objectContaining({ coding: expect.objectContaining({ code: "257553007" }) })
      }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/both eyes/i);
      expect(en).toMatch(/irritation/i);
      expect(th).toContain("ปรึกษาแพทย์");
    }
  });

  it.each(["Do not instill OU", "Clean OU"])(
    "keeps a locally selected abbreviation out of standing administration: %s", source => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.site).toBeUndefined();
      expect(row.doseAndRate).toBeUndefined();
      const graph=importCanonicalCourse(input).stages.flatMap(s=>s.administrations).find(a=>a.syntax?.instructionGraph?.actions?.length)?.syntax?.instructionGraph;
      const action=graph?.actions.find(a=>a.predicate.lemma===(source.startsWith("Do not")?"instill":"clean"));
      expect(action?.args.some(a=>a.role==="site"&&a.coding?.code==="40638003")).toBe(true);
      expect(action?.polarity==="negate").toBe(source.startsWith("Do not"));
      const label=formatSig(input,"long",{locale:"en",realizationMode:"normalized"});
      expect(label).toMatch(/both eyes|\bOU\b/i);
      expect(label).not.toMatch(/use the medication/i);
    }
  });

  it("retains the systemic reading of OD with an explicit tablet dose", () => {
    const parsed = parseSig("Take 1 tablet OD");
    expect(parsed.fhir[0]?.site).toBeUndefined();
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir[0]?.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });

  it("preserves the existing nonocular dosage-form context guard", () => {
    const parsed = parseSig("Use OU daily", { context: { dosageForm: "tablet" } });
    expect(parsed.fhir[0]?.site).toBeUndefined();
    expect(parsed.longText).toMatch(/\bOU\b/i);
  });
});
