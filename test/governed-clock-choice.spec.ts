import { describe, expect, it } from "vitest";

import * as ReleaseGraph627484 from "../src";

describe("FULL6278860982 selected guards and clock choices", () => {
  const api = ReleaseGraph627484;
  const fresh = <V>(value: V): V => JSON.parse(JSON.stringify(value));

  const procedures: Array<{
    id: string; source: string;
    expected: { clock: string; span: { start: number; end: number }; choice: boolean; call: boolean };
  }> = [
    JSON.parse("{\"id\":\"B01-governed-or\",\"finding\":\"B01\",\"source\":\"Reinsert the ring at 8 am or 8 pm\",\"expected\":{\"clock\":\"8 am or 8 pm\",\"span\":{\"start\":21,\"end\":33},\"choice\":true,\"call\":false}}"),
    JSON.parse("{\"id\":\"B01-single-clock\",\"finding\":\"B01\",\"source\":\"Reinsert the ring at 8 pm\",\"expected\":{\"clock\":\"8 pm\",\"span\":{\"start\":21,\"end\":25},\"choice\":false,\"call\":false}}"),
    JSON.parse("{\"id\":\"B01-choice-then-call\",\"finding\":\"B01\",\"source\":\"Reinsert the ring at 8 am or 8 pm, then call the clinic\",\"expected\":{\"clock\":\"8 am or 8 pm\",\"span\":{\"start\":21,\"end\":33},\"choice\":true,\"call\":true}}"),
  ];
  for (const fixture of procedures) it(fixture.id, () => {
    const parsed = api.parseSig(fixture.source);
    const original = structuredClone(parsed);
    const inputs = [parsed.meta.canonical.course!, fresh(api.toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)];
    for (const input of inputs) {
      const before = structuredClone(input);
      const graph = api.importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      const action = graph.actions.find(frame => frame.predicate.lemma === "reinsert")!;
      const times = action.args.filter(arg => arg.role === api.AdviceArgumentRole.Time);
      expect(action.args.find(arg => arg.role === api.AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(times).toHaveLength(1);
      const expected = fixture.expected;
      expect(times[0]).toMatchObject({ text: expected.clock, relation: api.AdviceRelation.On });
      if (expected.choice) {
        expect(times[0].span).toMatchObject(expected.span);
        expect(fixture.source.slice(expected.span.start, expected.span.end)).toBe(expected.clock);
        expect(times[0].normalized ?? "").not.toMatch(/^(?:08|20):00(?::00)?$/);
        const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.toLowerCase().split("8 am or 8 pm")).toHaveLength(2);
      } else expect(times[0].normalized).toBe("20:00:00");
      expect(graph.actions.filter(frame => frame.predicate.lemma === "call")).toHaveLength(expected.call ? 1 : 0);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});
