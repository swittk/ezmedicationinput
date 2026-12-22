import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";

it.each([
  { locale: "en", source: "If the patch comes loose, reapply; if it no longer adheres, apply a fresh patch to the left arm.",
    guards: ["the patch comes loose", "it no longer adheres"], sites: [undefined, "the left arm"] },
  { locale: "th", source: "ถ้าแผ่นแปะหลุด, ทาซ้ำ; ถ้าติดไม่อยู่, ทาแผ่นใหม่ที่แขนซ้าย",
    guards: ["แผ่นแปะหลุด", "ติดไม่อยู่"], sites: [undefined, "แขนซ้าย"] },
  { locale: "en", source: "If patch falls off, reapply; if it will not stick, apply a new patch to another site. If skin dry, reapply; if still itching, apply a new patch to another site.",
    guards: ["patch falls off", "it will not stick", "skin dry", "still itching"], sites: [undefined, "another site", undefined, "another site"] }
] as const)("preserves each authored local guard without inferring a dose: $source", row => {
  const parsed = parseSig(row.source, { locale: row.locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(form));
    const members = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
    const actual: Array<[string, string | undefined, string | undefined]> = [];
    for (const member of members) {
      expect(member.amounts ?? []).toEqual([]);
      expect(member.schedule?.recurrence).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      if (!graph) continue;
      expect(graph.actions.length).toBe(graph.relations?.filter(link => link.kind === "if").length ?? 0);
      for (let i = 0; i < graph.actions.length; i++) {
        const frame = graph.actions[i], edges = graph.relations?.filter(link => link.kind === "if" && link.toActionIndex === i);
        expect(edges).toHaveLength(1);
        actual.push([frame.predicate.lemma, frame.args.find(a => a.role === "site")?.text, edges?.[0].condition?.text]);
      }
    }
    expect(actual).toEqual(row.guards.map((guard, i) => [i % 2 ? "apply" : "reapply", row.sites[i], guard]));
    expect(nextDueDoses(fresh, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
  }
});
