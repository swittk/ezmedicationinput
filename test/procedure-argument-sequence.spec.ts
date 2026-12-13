import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Shake well. Gargle. Shake well. Wash hands.", "en", ["shake", "gargle", "shake", "wash"],
    3, "785900008", "85562004", 2, "thoroughly",
    "Shake thoroughly; gargle; shake thoroughly. Wash the hands.", "เขย่าให้ทั่ว; กลั้วคอ; เขย่าให้ทั่ว. ล้างบริเวณมือ."],
  ["Shake well. Wash hands. Gargle.", "en", ["shake", "wash", "gargle"], 1, "785900008", "85562004", 0, "thoroughly",
    "Shake thoroughly. Wash the hands. Gargle.", "เขย่าให้ทั่ว. ล้างบริเวณมือ. กลั้วคอ."],
  ["Wash hands. Rub gently.", "en", ["wash", "rub"], 0, "785900008", "85562004", 1, "gently",
    "Wash the hands. Rub gently.", "ล้างบริเวณมือ. ถูเบาๆ."],
  ["เขย่าให้ทั่ว. ล้างมือ.", "th", ["shake", "wash"], 1, "785900008", "85562004", 0, "thoroughly",
    "Shake thoroughly. Wash the hand.", "เขย่าให้ทั่ว. ล้างบริเวณมือ."],
  ["Gargle. Shake well.", "en", ["gargle", "shake"], 0, "782168006", undefined, 1, "thoroughly",
    "Gargle the medication. Shake thoroughly.", "กลั้วคอยา. เขย่าให้ทั่ว."]
] as const)("retains each procedure and its own argument in %s",
  (source, locale, actions, primary, method, target, modified, manner, en, th) => {
    const p = parseSig(source, { locale });
    expect(p.meta.leftoverText).toBeFalsy();
    if (target) expect(p.warnings).toContainEqual(expect.stringMatching(/missing timing or PRN/i));
    for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir), toFhirR5Dosages(p.fhirNext)]) {
      const view = JSON.parse(JSON.stringify(value));
      const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const row = rows[0], graph = row.syntax!.instructionGraph!;
      expect(row.method?.coding?.[0].code).toBe(method);
      expect(row.target?.coding?.[0].code).toBe(target);
      expect(graph.primaryOwnership?.administrationActionIndex).toBe(primary);
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(actions);
      expect(graph.actions[modified].args).toMatchObject([{ role: "manner", conceptId: manner }]);
      if (target) expect(graph.actions[primary].args).toMatchObject([{ role: "site", coding: { code: target } }]);
      expect(graph.relations).toMatchObject(actions.slice(1).map((_, i) => ({
        kind: "then", implicit: true, fromActionIndex: i, toActionIndex: i + 1
      })));
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
  });
