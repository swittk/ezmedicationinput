import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

for (const [source, locale, action, condition, recipients] of [
  ["Do not take 2 tablets every evening on Wednesday then call the clinic unless dizzy.", "en", "take", "unless", [1]],
  ["Do not use 1 drop in the right eye every morning on Wednesday, call the clinic if dizzy.", "en", "use", "if", [1]],
  ["Do not use 1 drop in the right eye every morning on Wednesday, call the clinic unless dizzy.", "en", "use", "unless", [1]],
  ["Do not use 1 drop in the right eye every morning on Wednesday then call the clinic if dizzy.", "en", "use", "if", [1]],
  ["If dizzy, do not use 1 drop in the right eye every morning on Wednesday, call the clinic.", "en", "use", "if", [0, 1]],
  ["Do not use 1 drop in the right eye every morning on Wednesday if dizzy, call the clinic.", "en", "use", "if", [0]],
  ["Hold the evening dose on Wednesday, call the clinic if dizzy.", "en", "hold", "if", [1]],
  ["ห้ามกิน 1 เม็ดวันพุธ โทรหาคลินิกถ้าเวียนศีรษะ", "th", "take", "if", [1]],
] as const) {
  it("keeps the dizziness condition on its selected recipient in " + source, () => {
    const parsed = parseSig(source, { locale });
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(item => item.predicate.lemma)).toEqual([action, "call"]);
      expect(graph.actions.map(item => item.polarity)).toEqual([action === "hold" ? undefined : "negate", undefined]);
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "time", normalized: "wed" }));
      const predicates = graph.relations?.filter(item => item.kind === "if" || item.kind === "unless");
      expect(predicates).toMatchObject(recipients.map(toActionIndex => ({
        kind: condition, toActionIndex, condition: { coding: { code: "404640003" } },
      })));
    }
  });
}
