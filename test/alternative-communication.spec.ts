import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";

it.each([
  ["call", "Before breakfast, take 1 tablet at 08:00 daily for 2 days otherwise, call clinic", "otherwise,"],
  ["consult", "ก่อนอาหารเช้า, รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน มิฉะนั้น, พบแพทย์", "มิฉะนั้น,"]
])("keeps the alternative cue on the separate %s directive", (lemma, source, cue) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const meds=members.filter(m=>m.amounts?.length);expect(meds).toHaveLength(1);
    expect(meds[0].amounts![0].quantity.value).toBe(1);expect(meds[0].predicate).toBeUndefined();
    expect(meds[0].choice).toBeUndefined();
    const graphs=members.flatMap(m=>m.syntax?.instructionGraph?[m.syntax.instructionGraph]:[]);expect(graphs).toHaveLength(1);
    const graph=graphs[0];
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([lemma]);
    expect(graph.relations).toHaveLength(1);
    const start = source.indexOf(cue);
    expect(graph.relations![0]).toMatchObject({
      alternativeCue: true, text: cue, toActionIndex: 0, span: { start, end: start + cue.length }
    });
    expect(graph.relations![0].condition).toBeUndefined();
  }
});
