import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse } from "../src";
import { AdviceArgumentRole } from "../src/types";

const en = "Take 3 tablets once, then take 2 tablets 4 days after the first dose";
const th = "รับประทาน 3 เม็ด ครั้งเดียว แล้วรับประทาน 2 เม็ด หลังครั้งแรก 4 วัน";
describe("a condition between a referenced dose and clinical contact", () => {
  it.each([
    [en + " if nausea persists, consult the doctor.", "consult", "consult"],
    [en + " only if nausea persists, consult the doctor.", "take", "consult"],
    [en + " unless nausea persists, call the clinic.", "take", "call"],
    [en + ". Only if nausea persists, call the clinic.", "call", "call"],
    [en + "; only if nausea persists, consult the doctor.", "consult", "consult"],
    [en + " if nausea persists. Call the clinic.", "take", "call"],
    [en + " only if nausea persists; consult the doctor.", "take", "consult"],
    [th + " ถ้ายังคลื่นไส้, โทรหาคลินิก.", "call", "call"],
    [th + " เฉพาะเมื่อยังคลื่นไส้, โทรหาคลินิก.", "take", "call"]
  ])("keeps both actions and directs the guard to its original owner: %s", (source, owner, contact) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
      expect(rows[0].asNeeded).not.toBe(true);
      expect(rows[0].predicate).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["take", contact]);
      expect(graph.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 2, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, quantity: { value: 4, unit: "d" } })
      ]));
      const guards = graph.relations!.filter(link => link.kind === "if" || link.kind === "unless");
      expect(guards).toHaveLength(1);
      expect(graph.actions[guards[0].toActionIndex].predicate.lemma).toBe(owner);
    }
  });
});
