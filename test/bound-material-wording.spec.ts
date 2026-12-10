import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src/index";

describe("bound material wording follows its selected administration Action", () => {
  it("keeps the sunscreen water qualifier on Apply across native and fresh wire forms", () => {
    const source = "Apply sunscreen with water daily";
    const parsed = parseSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.method?.text).toBe("Apply sunscreen");
    expect(clause.route?.code).toBe("6064005");
    expect(clause.dose).toBeUndefined();
    const material = clause.additionalInstructions?.find(row =>
      row.frames?.some(frame => frame.args.some(argument => argument.conceptId === "water")));
    expect(material?.text).toBe("Apply with water");
    expect(material?.frames?.map(frame => frame.predicate.lemma)).toEqual(["apply"]);
    expect(material?.frames?.[0].args).toContainEqual(expect.objectContaining({
      role: "substance", conceptId: "water", relation: "with"
    }));

    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].method?.text).toBe("Apply sunscreen");
      expect(members[0].route?.coding?.some(code => code.code === "6064005")).toBe(true);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const rows = projectCanonicalCourse(course).fhir.flatMap(dose => dose.additionalInstruction ?? []);
      expect(rows.some(row => row.text === "Apply with water")).toBe(true);
      expect(rows.some(row => row.text === "Take with water")).toBe(false);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Apply sunscreen topically once daily");
      expect(en).toContain("Apply with water");
      expect(en).not.toMatch(/\bTake\b/iu);
      expect(en.match(/\bwater\b/giu)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ทากันแดด");
      expect(th.match(/น้ำ/gu)).toHaveLength(1);
      expect(th).not.toContain("รับประทาน");
      expect(course.instruction).toBe(source);
    }
  });
});
