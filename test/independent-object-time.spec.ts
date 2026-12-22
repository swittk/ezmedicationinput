import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const pair = ["08:00:00", "20:00:00"];
const from = "2027-01-04T00:00:00Z";
for (const [locale, source, method, times] of [
  ["en", "Take Averin at 08:00; Take Belora at 20:00; Take Celorin at 22:00", "take", [...pair, "22:00:00"]],
  ["th", "กิน Averin เวลา 08:00; กิน Belora เวลา 20:00; กิน Celorin เวลา 22:00", "take", [...pair, "22:00:00"]],
  ["en", "Take Averin at 08:00; take Belora; take Celorin at 22:00", "take", [pair[0], undefined, "22:00:00"]],
  ["en", "Take Averin at 08:00; Take Belora at 08:00", "take", [pair[0], pair[0]]],
  ["en", "Take Averin at 08:00; then take Belora at 20:00", "take", pair],
  ["en", "Take Averin at 08:00. Take Belora at 20:00.", "take", pair],
  ["en", "Use Averin at 08:00; Use Belora at 20:00", "use", pair],
  ["en", "Use Averin at 08:00; use Belora at 20:00; use Celorin at 22:00", "use", [...pair, "22:00:00"]],
  ["en", "Take Averin in the morning; Take Belora in the evening", "take", ["MORN", "EVE"]],
  ["th", "กิน Averin ตอนเช้า; กิน Belora ตอนเย็น", "take", ["the morning", "the evening"]]
] as const) {
  it(`binds each time to its own object in ${source}`, () => {
    const result = parseSig(source, { locale });
    const course = result.meta.canonical.course;
    if (!course) throw new Error("Missing course");
    expect(result.meta.leftoverText).toBeFalsy();

    const r6 = JSON.parse(JSON.stringify(result.fhirNext)) as typeof result.fhirNext;
    const objects = ["Averin", "Belora", "Celorin"];
    for (const representation of [course, JSON.parse(JSON.stringify(result.fhir)) as typeof result.fhir, r6, toFhirR5Dosages(r6)]) {
      const rows = importCanonicalCourse(representation).stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      const actions = graphs.flatMap(graph => graph.actions).sort((left, right) => left.span.start - right.span.start);
      expect(actions.map(action => ({
        method: action.predicate.lemma,
        objects: action.args.filter(arg => arg.role === "object").map(arg => arg.text),
        times: action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)
      }))).toEqual(times.map((time, i) => ({
        method,
        objects: [objects[i]],
        times: time === undefined ? [] : [time]
      })));
      for (const action of actions) {
        expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
      }
      if (source.includes("; then")) {
        expect(graphs.some(graph => graph.relations?.some(edge =>
          edge.kind === "then" && !edge.implicit &&
          graph.actions[edge.fromActionIndex]?.args.some(arg => arg.role === "object" && arg.text === "Averin") &&
          graph.actions[edge.toActionIndex]?.args.some(arg => arg.role === "object" && arg.text === "Belora")
        ))).toBe(true);
      }

      expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
      expect(nextDueDosesDetailed(representation, { from, orderedAt: from, timeZone: "UTC", limit: 6 })
        .flatMap(due => due.administration.amounts ?? [])).toEqual([]);
    }
  });
}
