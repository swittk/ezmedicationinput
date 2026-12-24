import { describe, expect, it } from "vitest";
import { parseSig } from "../src";
import {
  getMedicationInstructionAction,
  resolveMedicationInstructionActionByMethod,
} from "../src/instruction-action-terminology";
import { hasRegisteredConceptRolePrefix, resolveMedicationInstructionConcept } from "../src/instruction-concept-terminology";
import { AdviceArgumentRole, type ParseOptions } from "../src/types";

describe("Actual source incidence controls lexical dependencies", () => {
  it("does not change the procedure graph when vocabulary is unrelated", () => {
    const input = "shake bottle; wash hands; clean skin; shake bottle; wash hands; clean skin; shake bottle; wash hands.";
    const stock = parseSig(input, { locale: "en" });
    const configured = parseSig(input, { locale: "en", instructionConceptMap: {
      "clinic pad": { code: "clinic-pad", role: AdviceArgumentRole.Material, display: "Clinic pad" },
      "shake circuit": { code: "shake-circuit", role: AdviceArgumentRole.Object },
    } });
    expect(configured).toEqual(stock);
    expect(configured.meta.canonical!.clauses[0].instructionGraph!.actions).toHaveLength(8);
  });

  it("admits activity noun prefixes only for a reachable registered Activity", () => {
    const options: ParseOptions = { instructionConceptMap: {
      "local place": { role: AdviceArgumentRole.Site, aliases: ["taking the medication"] },
      "first term": { role: AdviceArgumentRole.Object, aliases: ["zindle shared"] },
      "other term": { role: AdviceArgumentRole.Activity, aliases: ["zindle shared", "clinic stretch"],
        display: "spurious display", localeAliases: { th: ["กิจกรรมคลินิก"] } }
    } };
    for (const blocked of ["taking the medicat", "zindle shar", ""])
      expect(hasRegisteredConceptRolePrefix(blocked, AdviceArgumentRole.Activity, options)).toBe(false);
    for (const admitted of ["taking the medicin", "clinic str", "กิจกรรมค", "spurious disp"])
      expect(hasRegisteredConceptRolePrefix(admitted, AdviceArgumentRole.Activity, options)).toBe(true);
    // A unique declared display is a real alternate spelling on cold
    // reparse; an ambiguous display or a different explicit noun is not.
    expect(resolveMedicationInstructionConcept("spurious display",options)?.code).toBe("other-term");
    for(const extra of [{"different activity context":{role:AdviceArgumentRole.Site,display:"spurious display"}},
        {"spurious display":{role:AdviceArgumentRole.Site}}]){
      const competing={instructionConceptMap:{...options.instructionConceptMap,...extra}};
      expect(hasRegisteredConceptRolePrefix("spurious disp",AdviceArgumentRole.Activity,competing)).toBe(false);
      expect(resolveMedicationInstructionConcept("spurious display",competing)?.role).not.toBe(AdviceArgumentRole.Activity);
      expect(resolveMedicationInstructionConcept("clinic stretch",competing)?.code).toBe("other-term");
    }
    expect(resolveMedicationInstructionConcept("taking the medication", options)?.role).toBe(AdviceArgumentRole.Site);
    expect(resolveMedicationInstructionConcept("zindle shared", options)?.role).toBe(AdviceArgumentRole.Object);
  });

  it("still admits a source-matched alias that selects material", () => {
    const options: ParseOptions = { locale: "en", instructionConceptMap: {
      "configured rinse fluid": { code: "clinic-rinse-fluid", role: AdviceArgumentRole.Substance, aliases: ["local water"] }
    } };
    const result = parseSig("Rinse with local water before use.", options);
    const actions = result.meta.canonical!.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
    expect(actions.some(a => a.args.some(x => x.conceptId === "clinic-rinse-fluid" && x.text === "local water"))).toBe(true);
  });
});

describe("Indexed action code and method bindings", () => {
  it("preserves dictionary order, display ranking and explicit-over-external coding", () => {
    const code = { system: "https://example.test/method", code: "x" };
    const map: ParseOptions = { instructionActionMap: {
      external: { code: "only-external", display: "Shared", externalCodings: [code] },
      earlier: { code: "first", display: "Earlier", coding: code },
      preferred: { code: "selected", aliases: ["Shared"], administrationMethod: code },
      later: { code: "first", display: "Later", administrationMethod: code },
      "Example Key": {},
      "separate system": { code: "unrelated", coding: { system: "https://other.test/method", code: "x" } },
    } };
    expect(resolveMedicationInstructionActionByMethod(code, map)?.code).toBe("first");
    expect(resolveMedicationInstructionActionByMethod({ ...code, display: "Shared" }, map)?.code).toBe("selected");
    expect(resolveMedicationInstructionActionByMethod({ ...code, display: "Unregistered" }, map)?.display).toBe("Earlier");
    expect(getMedicationInstructionAction("first", map)?.display).toBe("Earlier");
    expect(getMedicationInstructionAction("example-key", map)?.code).toBe("example-key");
  });
});
