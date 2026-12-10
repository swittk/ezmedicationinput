import { describe, expect, it } from "vitest";
import { formatSig, getAdviceLocaleAdapter, importCanonicalCourse, parseSig, registerAdviceLocaleAdapter } from "../src/index";

describe("joint coding with a selected condition", () => {
  const prefix = "Take 1 tablet daily. May cause drowsiness. If affected, do not drive or operate machinery";
  it.each([
    { tail: " and avoid alcohol.", targets: [1, 2], completeCode: false },
    { tail: ". Avoid alcohol.", targets: [1], completeCode: true }
  ])("keeps the authored condition domain with a registered provider for $tail", ({ tail, targets, completeCode }) => {
    const original = getAdviceLocaleAdapter("en")!;
    let calls = 0;
    registerAdviceLocaleAdapter({ ...original, finalize(text) {
      calls++;
      return original.finalize(text);
    } });
    try {
      const parsed = parseSig(prefix + tail, { locale: "en" });
      let joint = false;
      for (const row of parsed.fhir[0].additionalInstruction ?? [])
        for (const code of row.coding ?? []) if (code.code === "418914006") joint = true;
      expect(joint).toBe(completeCode);
      for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(view);
        const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
        const actual: number[] = [];
        for (const edge of graph.relations ?? []) if (edge.kind === "if") actual.push(edge.toActionIndex);
        expect(actual).toEqual(targets);
        const label = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
        expect(label.match(/may cause drowsiness/gi)).toHaveLength(1);
        expect(label.match(/operate machinery/gi)).toHaveLength(1);
        expect(label.match(/avoid alcoho/gi)).toHaveLength(1);
      }
      expect(calls).toBeGreaterThan(0);
    } finally {
      registerAdviceLocaleAdapter(original);
    }
  });
});
