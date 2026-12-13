import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseInstructionActions, realizeInstructionGraph } from "../src";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import type { CanonicalInstructionGraph, CanonicalSourceSpan } from "../src/types";

it("uses the supplied procedure connector role and retains unclassified wording in both languages", () => {
  const actions = [...parseInstructionActions("Wash hands"), ...parseInstructionActions("cover wound", 14)];
  expect(actions.map(action => action.predicate.lemma)).toEqual(["wash", "cover"]);
  const pair = (text: string, kind?: CanonicalSourceSpan["coordination"], opaque = false) => {
    const span = { text, start: 11, end: 13 };
    return { sourceText: "Wash hands " + text + " cover wound", sourceLocale: "en", actions,
      connectorSpans: [{ ...span, coordination: kind }], opaqueSpans: opaque ? [span] : undefined };
  };
  const check = (graph: CanonicalInstructionGraph, en: string, th: string) => {
    const row = { extension: [buildInstructionGraphExtension(graph)!] };
    const courses = [importCanonicalCourse([row]), importCanonicalCourse({ step: [{ component: [row] }] })];
    for (const [locale, wording] of [["en", en], ["th", th]]) {
      expect(realizeInstructionGraph(graph, locale)).toBe(wording);
      for (const course of courses)
        expect(formatSig(course, "long", { locale, realizationMode: "normalized" })).toBe(wording + ".");
    }
  };
  check(pair("ou", "disjunction", true), "Wash hands or cover the wound", "ล้างมือ หรือ ปิดคลุมแผล");
  check(pair("OR", "conjunction", true), "Wash hands and cover the wound", "ล้างมือ และ ปิดคลุมแผล");
  check(pair("ou"), "Wash hands ou cover the wound", "ล้างมือ ou ปิดคลุมแผล");
  check(pair("OR", undefined, true), "Wash hands OR cover the wound", "ล้างมือ OR ปิดคลุมแผล");
  const bare = { sourceText: "Wash hands OR cover wound", sourceLocale: "en", actions };
  check(bare, "Wash hands OR cover the wound", "ล้างมือ OR ปิดคลุมแผล");
  check({ ...bare, opaqueSpans: [{ text: "OR", start: 11, end: 13 }] },
    "Wash hands OR cover the wound", "ล้างมือ OR ปิดคลุมแผล");
  for (const [gap, rendered] of [
    [" OR ", " OR "], [",OR ", ",OR "], ["ou  ", " ou  "], ["\tou ", "\tou "], [" ou,", " ou, "]
  ]) {
    const graph = { ...bare, sourceText: "Wash hands" + gap + "cover wound" };
    expect(realizeInstructionGraph(graph, "en")).toBe("Wash hands" + rendered + "cover the wound");
  }
  for (const gap of ["    ", ";   ", ".   "]) {
    const graph = { ...bare, sourceText: "Wash hands" + gap + "cover wound" };
    expect(realizeInstructionGraph(graph, "en")).toBe("Wash hands; cover the wound");
  }
});
