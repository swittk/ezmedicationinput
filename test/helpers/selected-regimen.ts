import { vi } from "vitest";
import { parseSig } from "../../src/index";
import * as nativeParser from "../../src/parser";
import * as regimen from "../../src/regimen/regimen";
import * as hpsgSignature from "../../src/hpsg/signature";
import { selectedUtteranceClauseSigns } from "../../src/hpsg/utterance-model";
import type { BoundaryPlan, HpsgScheduleFeature, HpsgSign } from "../../src/hpsg/signature";
import type { ParserState } from "../../src/parser-state";
import type { ParseOptions } from "../../src/types";

type TypedLexicalSchedule = (
  args: Parameters<typeof hpsgSignature.lexicalSign>[0]
) => HpsgScheduleFeature | undefined;

/** Observe one actual public parse. Optional fixture facts enter the existing
 * lexical constructor before FS/evidence creation; the chart alone supplies scope. */
export function observeSelectedRegimen(
  input: string, options?: ParseOptions, typedSchedule?: TypedLexicalSchedule
) {
  const project = nativeParser.projectSelectedClauseSign;
  const build = regimen.buildRegimenGraph;
  const projected = new Map<HpsgSign, ParserState>();
  const observed: { plan?: BoundaryPlan; graph?: ReturnType<typeof build> } = {};
  const projection = vi.spyOn(nativeParser, "projectSelectedClauseSign").mockImplementation((...args) => {
    const state = project(...args);
    projected.set(args[2], state);
    return state;
  });
  const compilation = vi.spyOn(regimen, "buildRegimenGraph").mockImplementation((...args) => {
    observed.plan = args[0];
    observed.graph = build(...args);
    return observed.graph;
  });
  const construct = hpsgSignature.lexicalSign;
  const lexical = typedSchedule && vi.spyOn(hpsgSignature, "lexicalSign").mockImplementation(args => {
    const schedule = typedSchedule(args);
    return construct(schedule ? { ...args, synsem: { ...args.synsem,
      head: { ...args.synsem.head, schedule } } } : args);
  });
  let parsed: ReturnType<typeof parseSig>;
  try {
    parsed = parseSig(input, options);
  } finally {
    lexical?.mockRestore();
    projection.mockRestore();
    compilation.mockRestore();
  }
  const { plan, graph } = observed;
  if (!plan || !graph) throw new Error("Expected the public parse's selected regimen projection");
  const sign = plan.selectedHpsgSign;
  const daughters = selectedUtteranceClauseSigns(sign);
  if (!sign || !daughters) throw new Error("Expected an actual selected utterance for: " + input);
  const states = daughters.map(daughter => {
    const state = projected.get(daughter);
    if (!state) throw new Error("Expected the selected daughter to be projected by the public parse");
    return state;
  });
  return { parsed, sign, plan, graph, states, clauses: states.map(state => state.primaryClause) };
}
