import { expect, it, vi } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

import * as chart from "../src/hpsg/chart";
import type { HpsgSign } from "../src/hpsg/signature";

const provider: ParseOptions = { instructionActionMap: { wardpage: {
  code: "wardpage", display: "Page the ward", semanticClass: "communicate", procedural: true,
  argumentParser: "object-duration", argumentParserConfig: { directObjectCategory: "recipient" },
  realizer: "object-duration"
} } };

it.each([
  ["Wash the hands. Call the clinic.", [["wash", "hands"], ["call", "clinic"]]],
  ["Call the clinic. Wash your hands.", [["call", "clinic"], ["wash", "hands"]]],
  ["Wash the hands then wardpage the clinic.", [["wash", "hands"], ["wardpage", "clinic"]]],
  ["Shake the bottle. Avoid contact with eyes.", [["shake", "bottle"], ["avoid", "contact", "eye"]]],
  ["Wash the hands. Call the clinic. Avoid contact with eyes.", [["wash", "hands"], ["call", "clinic"], ["avoid", "contact", "eye"]]],
  ["ล้างมือ แล้วโทรหาแพทย์", [["wash", "hand"], ["call", "doctor"]]],
] as const)("retains each separate directive and its actual arguments: %s", (source, expected) => {
  const result = parseSig(source, provider);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toHaveLength(0);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => [action.predicate.lemma, ...action.args.map(arg => arg.conceptId ?? arg.text)])).toEqual(expected);
    const warning = actions.find(action => action.force === "warning");
    if (expected.some(([action]) => action === "avoid"))
      expect(warning?.args).toMatchObject([{ role: "object", text: "contact" }, { role: "site", relation: "with", conceptId: "eye" }]);
  }
});


// A locally proved reading competes; it is not an exclusive grammar cut.
it("still offers the original site to an added, reachable production", () => {
  const source = "Wash hands. Call the clinic.";
  const expected = parseSig(source);
  expect(expected.meta.leftoverText).toBeFalsy();
  const observed = new Set<string>();
  const original = chart.parseHpsgChart;
  const registration = vi.spyOn(chart, "parseHpsgChart").mockImplementation(
    (context, grammar, options, closure, ranks) => original(context, { ...grammar,
      phraseRules: [...grammar.phraseRules, {
        id: "test.independent-procedure-site", admission: "exhaustive", left: "instruction-sign", right: "site-sign",
        combine(_context: unknown, left: HpsgSign, right: HpsgSign) {
          observed.add(left.tokens.map(t => t.lower).join(" ") + "|" + right.tokens.map(t => t.lower).join(" "));
          return undefined;
        }
      }]
    }, options, closure, ranks));
  try {
    expect(parseSig(source).fhir).toEqual(expected.fhir);
    expect(observed.has("wash|hands")).toBe(true);
  } finally {
    registration.mockRestore();
  }
});
