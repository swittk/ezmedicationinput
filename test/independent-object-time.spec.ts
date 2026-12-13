import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const pair = ["08:00:00", "20:00:00"];
for (const [locale, source, times, additional] of [
  ["en", "Take Averin at 08:00; Take Belora at 20:00; Take Celorin at 22:00", [...pair, "22:00:00"], []],
  ["th", "กิน Averin เวลา 08:00; กิน Belora เวลา 20:00; กิน Celorin เวลา 22:00", [...pair, "22:00:00"], []],
  ["en", "Take Averin at 08:00; take Belora; take Celorin at 22:00", [pair[0], undefined, "22:00:00"], ["Take Belora"]],
  ["en", "Take Averin at 08:00; Take Belora at 08:00", [pair[0], pair[0]], []],
  ["en", "Take Averin at 08:00; then take Belora at 20:00", pair, []],
  ["en", "Take Averin at 08:00. Take Belora at 20:00.", pair, ["Take Belora at 20:00"]],
  ["en", "Use Averin at 08:00; Use Belora at 20:00", pair, ["Use belora at 20:00:00"]],
  ["en", "Use Averin at 08:00; use Belora at 20:00; use Celorin at 22:00", [...pair, "22:00:00"],
    ["Use averin at 08:00:00", "Use belora at 20:00:00"]],
  ["en", "Take Averin in the morning; Take Belora in the evening", ["MORN", "EVE"], ["in the morning", "in the evening"]],
  ["th", "กิน Averin ตอนเช้า; กิน Belora ตอนเย็น", ["the morning", "the evening"], ["กิน Belora ตอนเย็น"]]
] as const) {
  it(`binds each time to its own object in ${source}`, () => {
    const result = parseSig(source, { locale });
    const course = result.meta.canonical.course;
    if (!course) throw new Error("Missing course");
    expect(result.meta.leftoverText).toBeFalsy();
    for (const representation of [course, result.fhir, result.fhirNext]) {
      const rows = importCanonicalCourse(representation).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const graph = rows[0].syntax?.instructionGraph;
      if (!graph) throw new Error("Missing instruction graph");
      expect(rows[0].schedule).toBeUndefined();
      expect(rows[0].additionalInstructions?.map(item => item.text) ?? []).toEqual(additional);
      expect(graph.actions.map(a => a.args[0].text)).toEqual(["Averin", "Belora", "Celorin"].slice(0, times.length));
      expect(graph.actions.map(a => a.args.find(arg => arg.role === "time")?.normalized)).toEqual(times);
      expect(graph.relations).toHaveLength(times.length - 1);
      for (let i = 0; i < times.length; i++) {
        const frame = graph.actions[i];
        expect(source.slice(frame.span.start, frame.span.end)).toBe(frame.sourceText);
        if (!i) continue;
        const previous = graph.actions[i - 1], marker = source.slice(previous.span.end, frame.span.start).trim();
        const edge = graph.relations?.[i - 1];
        expect(edge).toMatchObject({ kind: "then", text: marker, fromActionIndex: i - 1, toActionIndex: i });
        expect(!!edge?.implicit).toBe(marker !== "; then");
      }
    }
  });
}
