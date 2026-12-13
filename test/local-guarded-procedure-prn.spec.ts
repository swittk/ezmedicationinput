import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("guarded procedure Activity with its own indication", () => {
  const guarded = "If irritated, clean skin after rinse with warm water and if redness develops, wash hands after rinse with clean water as needed for itching";
  it.each([guarded + ".", guarded + " and " + guarded + "."])(
    "keeps conditional ownership and does not invent medication for %s", source => {
      const n = source === guarded + "." ? 1 : 2;
      const options = { locale: "en" as const };
      const selected = parseClauseSign(source, options)!;
      const events = selected.synsem.cont.eventSelections!;
      const local = events.filter(event => event.owner?.predicate.lemma === "wash");
      expect(local).toHaveLength(n);
      expect(selected.synsem.valence.prn).toBeUndefined();
      for (const event of local) {
        expect(event.daughters).toHaveLength(1);
        const daughter = event.daughters[0];
        expect(daughter.relation).toBe("after");
        const inner = daughter.nominal.actionSynsem!.valence.instructionActions![0];
        expect(inner.predicate.lemma).toBe("rinse");
        expect(inner.args).toMatchObject([
          { role: "substance", relation: "with", text: "clean water" },
          { role: "manner", text: "as needed for itching",
            components: [{ role: "qualifier", text: "itching", coding: { code: "418363000" } }] }
        ]);
        for (const argument of inner.args)
          expect(source.slice(argument.span!.start, argument.span!.end)).toBe(argument.text);
      }
      const parsed = parseSig(source, options);
      expect(parsed.fhir.every(row => !row.asNeeded && !row.doseAndRate)).toBe(true);
      expect(parsed.longText).not.toContain("Use the medication");
      for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
        const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
        const kinds: string[] = [];
        for (let i = 0; i < n; i++) kinds.push("clean", "wash");
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(kinds);
        if (!graph.relations) throw new Error("Expected a relation for each guarded action");
        const scopes = graph.relations.filter(scope => scope.kind === "if");
        expect(scopes).toHaveLength(n * 2);
        for (let i = 0; i < n * 2; i++)
          expect(scopes[i]).toMatchObject({ toActionIndex: i, condition: {
            text: i % 2 ? "redness develops" : "irritated"
          } });
      }
    });

  it("retains a configured indication on the selected nested Manner", () => {
    const text = guarded.replace("itching", "clinic finding") + ".";
    const coding = { system: "urn:clinic", code: "prn-1", display: "Clinic finding" };
    const selected = parseClauseSign(text, { locale: "en", prnReasonMap: {
      "clinic finding": { text: "clinic finding", coding }
    } })!;
    const outer = selected.synsem.cont.eventSelections!.find(event => event.owner?.predicate.lemma === "wash")!;
    const inner = outer.daughters[0].nominal.actionSynsem!.valence.instructionActions![0];
    expect(inner.args).toContainEqual(expect.objectContaining({
      role: "manner", text: "as needed for clinic finding",
      components: [expect.objectContaining({ text: "clinic finding", coding })]
    }));
    expect(selected.synsem.valence.prn).toBeUndefined();
  });

  it("does not split an authored registered material at an internal PRN surface", () => {
    const text = guarded.replace(" for itching", "") + ".";
    const phrase = "clean water as needed";
    const coding = { system: "urn:clinic", code: "material-1", display: "Registered preparation material" };
    const selected = parseClauseSign(text, { locale: "en", instructionConceptMap: {
      [phrase]: { role: AdviceArgumentRole.Substance, code: "material-1", display: phrase, coding }
    } })!;
    const outer = selected.synsem.cont.eventSelections!.find(event => event.owner?.predicate.lemma === "wash")!;
    const inner = outer.daughters[0].nominal.actionSynsem!.valence.instructionActions![0];
    expect(inner.args).toMatchObject([{ role: "substance", text: phrase, coding }]);
    expect(selected.synsem.valence.prn).toBeUndefined();
  });
});
