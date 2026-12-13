import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Rub gently after use, shake well.", "en", 0, "after", "shake", ",",
    "Rub gently after use; shake thoroughly.", "ถูเบาๆหลังใช้; เขย่าให้ทั่ว."],
  ["Shake well. Rub gently after use.", "en", 1, "after", "shake", ".",
    "Shake thoroughly; rub gently after use.", "เขย่าให้ทั่ว; ถูเบาๆหลังใช้."],
  ["Rub gently before use. Gargle.", "en", 0, "before", "gargle", ".",
    "Rub gently before use; gargle.", "ถูเบาๆก่อนใช้; กลั้วคอ."],
  ["ถูเบาๆ หลังใช้. เขย่าให้ทั่ว.", "th", 0, "after", "shake", ".",
    "Rub gently after use; shake thoroughly.", "ถูเบาๆหลังใช้; เขย่าให้ทั่ว."]
] as const)("links the Activity to the procedure with its own Manner in %s",
  (text, locale, owner, relation, neighbor, marker, en, th) => {
    const p = parseSig(text, { locale });
    expect(p.warnings).toEqual([]);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir), toFhirR5Dosages(p.fhirNext)]) {
      const value = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(2);
      expect(graph.actions[owner].predicate.lemma).toBe("rub");
      expect(graph.actions[owner].args).toMatchObject([
        { role: "manner", conceptId: "gently" }, { role: "activity", conceptId: "use", relation }
      ]);
      const other = graph.actions[1 - owner];
      expect(other.predicate.lemma).toBe(neighbor);
      expect(other.args.map(arg => arg.role)).toEqual(neighbor === "shake" ? ["manner"] : []);
      expect(graph.relations).toMatchObject([
        { kind: "then", implicit: true, fromActionIndex: 0, toActionIndex: 1, text: marker }
      ]);
      expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
  });
