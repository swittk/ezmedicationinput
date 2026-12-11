import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src/index";
import { AdviceArgumentRole, type ParseOptions } from "../src/types";

describe("WITH advice on the selected administration", () => {
  it.each([
    { kind: "opaque Object", registered: false },
    { kind: "registered Material", registered: true }
  ])("keeps the topical Action with $kind", ({ registered }) => {
    const source = "Apply to the wound with gauze.";
    const options: ParseOptions = registered ? {
      locale: "en",
      instructionConceptMap: {
        gauze: { role: AdviceArgumentRole.Material, code: "clinicMaterial", display: "Gauze" }
      }
    } : { locale: "en" };
    const parsed = parseSig(source, options);
    const clause = parsed.meta.canonical.clauses[0];
    const text = registered ? "Apply with Gauze" : "Apply with gauze";
    expect(clause.site?.text).toBe("wound");
    expect(clause.additionalInstructions).toHaveLength(1);
    const row = clause.additionalInstructions![0];
    expect(row.text).toBe(text);
    expect(row.frames).toMatchObject([{
      predicate: { lemma: "apply" },
      args: [{ role: registered ? "material" : "object", relation: "with", text: "gauze" }]
    }]);
    expect(row.frames?.[0].args[0].conceptId).toBe(registered ? "clinicMaterial" : undefined);

    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].method?.text).toBe("Apply");
      expect(members[0].route?.coding?.map(coding => coding.code)).toContain("6064005");
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule).toBeUndefined();
      const projected = projectCanonicalCourse(course);
      for (const rows of [projected.fhir, toFhirR5Dosages(projected.fhirNext)]) {
        expect(rows.flatMap(dose => dose.additionalInstruction?.map(item => item.text) ?? [])).toEqual([text]);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("to the wound");
      expect(en).toContain(text);
      expect(th).toContain("แผล");
      for (const label of [en, th]) {
        expect(label.match(/gauze/giu)).toHaveLength(1);
        expect(label).not.toMatch(/\btake\b|รับประทาน/iu);
      }
    }
  });

  it("retains an actual Take and its tablet with an opaque accompaniment", () => {
    const parsed = parseSig("Take 1 tablet with grapefruit juice.", { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].method?.text).toBe("Take");
      expect(members[0].route?.coding?.map(coding => coding.code)).toContain("26643006");
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Take with grapefruit juice");
    }
  });
});
