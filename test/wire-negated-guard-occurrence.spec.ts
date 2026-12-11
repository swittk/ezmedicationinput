import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";

describe("selected withholding translations across wire imports", () => {
  for (const { source, name } of [
    { source: "Take 1 tablet twice daily. Do not take if a rash develops.", name: "a rash develops" },
    { source: "Take 1 tablet once daily. Do not take if you have a fever.", name: "you have a fever" }
  ]) it(`renders one fresh withholding instruction for ${name}`, () => {
    const parsed = parseSig(source, { locale: "en" });
    const labels = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(value => {
      const input = JSON.parse(JSON.stringify(value));
      const before = JSON.stringify(input);
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(administration.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name } });
      expect(th.split("เว้นแต่")).toHaveLength(2);
      expect(en.split("unless")).toHaveLength(2);
      expect(th).not.toContain("ห้ามรับประทาน");
      if (name === "you have a fever") {
        expect(administration.predicate).toMatchObject({ condition: { finding: { code: "386661006" } } });
        expect(th.split("มีไข้")).toHaveLength(2);
      } else expect(th.split(name)).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
      return { en, th };
    });
    expect(labels[1]).toEqual(labels[0]);
    expect(labels[2]).toEqual(labels[0]);
  });
});
