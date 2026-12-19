import "../src/index";
import { expect, it } from "vitest";
import { tokenize, clauseProjectionDependencies } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { siteLexicalRule } from "../src/hpsg/rules/site-rules";
import { scalarUnificationConstraint } from "../src/hpsg/guarded-directive-domains";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";

it("keeps the original provider coding partners separate on a governed Site", () => {
  const text = "Wash on the clinicarm at 08:00";
  const readings = [
    { system: "urn:clinic|ward", code: "face" }, { system: "urn:clinic", code: "ward|face" },
    { code: "face" }, { system: "", code: "face" }
  ];
  const keys = new Set<string>();
  for (const coding of readings) {
    const options = { siteCodeMap: { clinicarm: { text: "Clinic target", coding } } };
    const ctx = eventContext(tokenize(text), undefined, options, text);
    ctx.deps = clauseProjectionDependencies(ctx.state, options);
    prepareInstructionCandidates(ctx);
    const sites = siteLexicalRule().match(ctx, 1);
    const sign = sites.find(value => value.synsem.valence.site?.coding?.code === coding.code);
    expect(sign).toBeDefined();
    const port = scalarUnificationConstraint(sign!, ctx);
    expect(port?.localSiteGovernor).toMatchObject({ relation: "on", ...coding });
    keys.add(port!.key);
  }
  expect(keys.size).toBe(readings.length);
});
