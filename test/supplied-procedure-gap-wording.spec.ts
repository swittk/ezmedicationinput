import { expect, it } from "vitest";
import {
  AdviceRelation, formatSig, importCanonicalCourse, parseInstructionActions,
  realizeInstructionGraph, toFhirR5Dosages, type CanonicalInstructionGraph
} from "../src";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";

it.each(["then", "แล้ว", "but", "ou", "or", "หรือ"])("keeps an unclassified interval without granting it a new role (%s)", word => {
  const left = "Wash hands", right = "Cover the wound", start = left.length + 1, end = start + word.length;
  const sourceText = left + " " + word + " " + right;
  const actions = [...parseInstructionActions(left), ...parseInstructionActions(right, end + 1)];
  const bare: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions };
  const complete: CanonicalInstructionGraph = { ...bare, relations: [{
    kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1,
    text: word, span: { start, end }
  }] };
  const coded: CanonicalInstructionGraph = { ...bare, connectorSpans: [{
    text: word, start, end, coordination: "disjunction",
    actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
  }] };
  const cases: [CanonicalInstructionGraph, string, string][] = [
    [bare, "Wash hands " + word + " cover the wound", "ล้างมือ " + word + " ปิดคลุมแผล"]
  ];
  if (word === "then" || word === "แล้ว") cases.push(
    [complete, "Wash hands; then cover the wound", "ล้างมือ จากนั้นปิดคลุมแผล"]);
  if (word === "or" || word === "หรือ") cases.push(
    [coded, "Wash hands or cover the wound", "ล้างมือ หรือ ปิดคลุมแผล"]);
  for (const [graph, en, th] of cases) {
    for (const [locale, expected] of [["en", en], ["th", th]]) {
      expect(realizeInstructionGraph(graph, locale), word).toBe(expected);
      const row = { extension: [buildInstructionGraphExtension(graph)!] };
      for (const input of [row, importCanonicalCourse(row), structuredClone(toFhirR5Dosages({ step: [{ component: [row] }] }))]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });

        expect(label).toBe(expected + ".");
      }
    }
  }
});
