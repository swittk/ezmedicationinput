import { expect, it } from "vitest";
import { parseSig, parseSigAsync } from "../src/index";
import { hasSymptomPrefix, resolveSymptomDefinition } from "../src/symptom-terminology";

const coded = (code: string, text: string) => ({ text, coding: { system: "urn:clinic", code } });

it("keeps the first alias and honors configured map priority", () => {
  const first = { ...coded("first", "Registered pain"), aliases: ["platelet pain"] };
  const second = coded("second", "platelet pain");
  const options = { symptomMap: { first, second }, prnReasonMap: { other: coded("override", "platelet pain") } };
  expect(hasSymptomPrefix("platelet pa", options.symptomMap)).toBe(true);
  expect(hasSymptomPrefix("platelet fever", options.symptomMap)).toBe(false);
  expect(resolveSymptomDefinition("platelet pain", options.symptomMap)?.coding?.code).toBe("first");
  expect(resolveSymptomDefinition("platelet pain", options.prnReasonMap, options.symptomMap)?.coding?.code).toBe("override");
});

it("resolves a configured finding and an independent async provider", async () => {
  const instruction = "Take 1 tablet if pain.";
  const parsedMap = parseSig(instruction, { prnReasonMap: { pain: coded("clinic", "pain") } });
  expect(parsedMap.items[0].fhir.asNeededFor?.[0]?.coding?.[0]?.code).toBe("clinic");
  const requested: string[] = [];
  const parsed = await parseSigAsync(instruction, { prnReasonResolvers: [async request => {
    requested.push(request.normalized);
    return coded("async", "pain");
  }] });
  expect(requested).toContain("pain");
  expect(parsed.items[0].fhir.asNeededFor?.[0]?.coding?.[0]?.code).toBe("async");
});
