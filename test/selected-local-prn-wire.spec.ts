import { expect, it } from "vitest";
import { AdviceArgumentRole, type FhirExtension } from "../src/types";
import { buildInstructionGraphExtension, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL,
  parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

it("reads the Action's PRN from an independent FHIR flag and keeps unmarked wording unclassified", () => {
  const indication = { url: "asNeeded", valueBoolean: true, id: "local-indication" };
  const annotation = { url: "urn:clinic:note", valueString: "After application" };
  function external(text: string, fields: FhirExtension[]): FhirExtension {
    return { url: MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, extension: [
      { url: "action", extension: [
        { url: "predicateLemma", valueString: "rinse" }, { url: "semanticClass", valueString: "rinse" },
        { url: "force", valueCode: "sequence" }, { url: "sourceText", valueString: text },
        { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: text.length },
        { url: "argument", extension: [{ url: "role", valueCode: "manner" }, ...fields] }
      ] }
    ] };
  }
  const coded = external("Rinse PRN", [indication, annotation]);
  const wording = external("Rinse as needed", [{ url: "text", valueString: "as needed" }]);
  const parsed = parseInstructionGraphExtension([coded])!;
  expect(parsed.actions[0].args[0]).toMatchObject({ role: AdviceArgumentRole.Manner, asNeeded: true, text: "" });
  const rebuilt = buildInstructionGraphExtension(parsed)!;
  const action = rebuilt.extension!.find(f => f.url === "action")!;
  const argument = action.extension!.find(f => f.url === "argument")!;
  expect(argument.extension).toEqual(expect.arrayContaining([indication, annotation]));
  const legacy = parseInstructionGraphExtension([wording])!.actions[0].args[0];
  expect(legacy.text).toBe("as needed");
  expect(legacy.asNeeded).toBeUndefined();
});
