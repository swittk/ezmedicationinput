import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("two guarded actions keep distinct predicates", () => {
  it.each([
    ["English with a comma", "Do not take 1 tablet on Wednesday if fever develops, call the clinic if dizzy."],
    ["English without a comma", "Do not take 1 tablet on Wednesday if fever develops call the clinic if dizzy."],
    ["Thai without a comma", "ห้ามกิน 1 เม็ดวันพุธถ้ามีไข้ โทรหาคลินิกถ้าเวียนศีรษะ"],
    ["Thai with a comma", "ห้ามกิน 1 เม็ดวันพุธถ้ามีไข้, โทรหาคลินิกถ้าเวียนศีรษะ"]
  ] as const)("attaches fever to the prohibition and dizziness to Call in %s", (_, source) => {
    const parsed = parseSig(source);
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const input = JSON.parse(JSON.stringify(form));
      const { administrations } = importCanonicalCourse(input).stages[0];
      expect(administrations).toHaveLength(1);
      const graph = administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["take", "call"]);
      expect(graph.actions[0].polarity).toBe("negate");
      expect(graph.actions[1].polarity).toBeUndefined();
      expect(graph.relations?.filter(edge => edge.kind === "if")).toMatchObject([
        { toActionIndex: 0, condition: { coding: { code: "386661006" } } },
        { toActionIndex: 1, condition: { coding: { code: "404640003" } } }
      ]);
      const normalized = (locale: string) => formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(normalized("en")).toMatch(/Do not take 1 tablet.*Wednesday if fever.*call.*if dizz/i);
      expect(normalized("th")).toMatch(/ห้าม.*1 เม็ด.*วันพุธถ้ามีไข้.*โทร.*ถ้าเวียนศีรษะ/u);
    }
  });
});
