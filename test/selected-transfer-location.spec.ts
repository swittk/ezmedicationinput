import { expect, it } from "vitest";
import { formatSig, parseInstructionActions, parseSig, parseSigAsync } from "../src";
import { parseClauseSign } from "../src/parser";
import { AdviceArgumentRole } from "../src/types";

it.each([
  ["Pour 3 mL into a cup", "3 mL", "cup", "en"],
  ["Pour 1-2 mL into the cup", "1-2 mL", "cup", "en"],
  ["เท 3 มิลลิลิตรลงในถ้วย", "3 มิลลิลิตร", "ถ้วย", "th"]
])("selects a single measured argument and a separate destination in %s", (text, measure, vessel, locale) => {
  const { valence } = parseClauseSign(text, { locale }).synsem;
  const destination = valence.instructionActions![0].args.find(a => a.role === AdviceArgumentRole.Destination);
  expect(destination).toBeDefined();
  expect(valence.site?.destination).toBe(destination);
  expect(valence.site?.lookupRequest).toMatchObject({ text: vessel, inputText: text });
  const parsed = parseSig(text, { locale });
  const clause = parsed.meta.canonical.clauses[0];
  const args = clause.instructionGraph!.actions[0].args;
  expect(args.map(a => a.role)).toEqual([AdviceArgumentRole.Destination, AdviceArgumentRole.Amount]);
  expect(args[0].text).toContain(vessel);
  expect(args[1].text).toBe(measure);
  expect(clause.site).toBeUndefined();
  expect(parsed.fhir[0].site).toBeUndefined();
  for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const label = formatSig(view, "long", { locale });
    expect(label.split(vessel)).toHaveLength(2);
    expect(label.split(measure)).toHaveLength(2);
  }
});

it("keeps the preparation vessel separate from the next administration and its explicit Site", () => {
  const preparation = "Shake bottle before use; pour 3 mL into a cup; ";
  const unspecified = parseSig(preparation + "apply a thin layer twice daily");
  expect(unspecified.fhir[0].site).toBeUndefined();
  expect(unspecified.fhir[0].timing?.repeat?.frequency).toBe(2);
  expect(unspecified.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(3);
  const specified = parseSig(preparation + "apply to the wound twice daily");
  expect(specified.fhir.map(d => d.site?.text).filter(Boolean)).toEqual(["wound"]);
  const palm = parseClauseSign("Pour 3 mL into the palm").synsem.valence.site;
  expect(palm?.destination).toBeUndefined();
  expect(palm?.actionOwner).toBeDefined();
  expect(parseSig("Pour 3 mL into the palm").fhir[0].site?.text).toBe("palm");
});

it("preserves an explicit coded Theme on the same span as an Amount", () => {
  const [frame] = parseInstructionActions("Pour 3 mL into the cup", 0, {
    instructionConceptMap: { "3 mL": { code: "clinic-sample", role: AdviceArgumentRole.Theme, display: "3 mL" } }
  });
  expect(frame.args[0]).toMatchObject({ role: AdviceArgumentRole.Theme, conceptId: "clinic-sample" });
});

it("preserves an explicit recipient sharing the destination spelling and the original request", () => {
  const starts: number[] = [];
  const source = "Pour 3 mL into a cup; apply to a cup";
  const result = parseSig(source, { siteCodeResolvers: request => {
    starts.push(request.range!.start);
    return undefined;
  } });
  expect(starts).toEqual([source.indexOf("cup")]);
  expect(result.fhir[0].site?.text).toBe("cup");
});

it("keeps provisional lookups in source order and propagates resolver errors", async () => {
  const source = "Pour 3 mL into a cup; apply to the wound twice daily";
  const sites: string[] = [];
  const result = await parseSigAsync(source, { siteCodeResolvers: async request => {
    sites.push(request.text);
    return undefined;
  } });
  expect(sites).toEqual(["cup", "wound"]);
  expect(result.fhir.map(d => d.site?.text).filter(Boolean)).toEqual(["wound"]);
  const failure = new Error("site resolver failed");
  expect(() => parseSig(source, { siteCodeResolvers: () => { throw failure; } })).toThrow(failure);
});
