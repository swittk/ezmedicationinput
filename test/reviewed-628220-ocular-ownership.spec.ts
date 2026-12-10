import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, calculateTotalUnits, evaluateMedicationCondition,
  formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};
import * as review628220 from "../src";
import { lexInput as lex628220 } from "../src/lexer/lex";
import { actionMatchAt as action628220 } from "../src/instruction-action-parser";
describe("FULL6282200340 measured wording and selected clinical arguments", () => {
  const A = AdviceArgumentRole, R = AdviceRelation, F = review628220.AdviceForce;
  function checkGraph(graph: review628220.CanonicalInstructionGraph, check: (
    saved: review628220.CanonicalInstructionGraph, render: (locale: string) => string
  ) => void) {
    const original = structuredClone(graph);
    const r5 = fresh([{ extension: [review628220.buildInstructionGraphExtension(graph)!] }]);
    const native = importCanonicalCourse(r5);
    for (const input of [native, r5, fresh(review628220.projectCanonicalCourse(native).fhirNext)]) {
      const before = structuredClone(input);
      const saved = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      check(saved, locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
      expect(input).toStrictEqual(before);
    }
    expect(graph).toStrictEqual(original);
  }

  it("I13 exports inherited eye laterality in Thai whole Site wording and preserves generic Coding", () => {
    for (const [side, supplied, expected] of [
      ["left", "ตา", "ตาซ้าย"], ["right", "ตา", "ตาขวา"],
      ["left", "ตาซ้าย", "ตาซ้าย"], ["left", "บริเวณที่แพทย์ระบุ", "บริเวณที่แพทย์ระบุ"]
    ]) {
      const canonical = side + " eye", coding = { system: "http://snomed.info/sct", code: "81745001" };
      const options = { siteCodeSelections: { canonical, resolution: { coding, text: "eye", i18n: { th: supplied } } } };
      const original = structuredClone(options);
      const parsed = parseSig("Instill 1 drop into the " + canonical + " daily", options);
      const projected = review628220.projectCanonicalCourse(parsed.meta.canonical.course!);
      const r5 = fresh(projected.fhir), r6 = fresh(projected.fhirNext);
      for (const site of [r5[0].site, r6.step![0].component![0].site?.concept]) {
        expect(site?.text).toContain(canonical);
        expect(site?.coding).toContainEqual(expect.objectContaining(coding));
        const labels = (site?._text?.extension ?? [])
          .filter(ext => ext.url === "http://hl7.org/fhir/StructureDefinition/translation" &&
            ext.extension?.some(part => part.url === "lang" && part.valueCode === "th"))
          .map(ext => ext.extension?.find(part => part.url === "content")?.valueString);
        expect(labels).toStrictEqual([expected]);
      }
      for (const input of [parsed.meta.canonical.course!, r5, r6]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
      expect(options).toStrictEqual(original);
    }
  });

  it("B01 inherits the uncoded lower eyelid head for a separately measured right daughter", () => {
    for (const tail of ["right", "right lower eyelid"]) {
      const source = "Apply 1 cm of ointment to the left lower eyelid and 2 cm to the " + tail;
      for (const input of views(parseSig(source))) {
        const before = structuredClone(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => member.target?.text)).toEqual(["left lower eyelid", "right lower eyelid"]);
        expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
          { value: 1, unit: "cm line" }, { value: 2, unit: "cm line" }
        ]);
        for (const member of members) {
          expect(member.target?.coding ?? []).toEqual([]);
          expect(member.choice).toBeUndefined();
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

});
