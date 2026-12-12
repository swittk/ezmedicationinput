import { describe, expect, it } from "vitest";
import { parseSig } from "../src";
import { AdviceArgumentRole } from "../src/types";
import { parseClauseSign } from "../src/parser";

describe("source ownership within a measured administration", () => {
  it.each([
    ["en", "take 1 tablet with food or milk", "disjunction"],
    ["en", "Take 1 tablet with food and milk", "conjunction"],
    ["th", "รับประทานยา 1 เม็ด พร้อมอาหารหรือนม", "disjunction"],
    ["th", "รับประทานยา 1 เม็ด พร้อมอาหารและนม", "conjunction"]
  ] as const)("selects the two authored operands in %s · %s", (locale, text, coordination) => {
    const sign = parseClauseSign(text, { locale });
    const event = sign?.synsem.cont.eventSelections?.find(e => e.kind === "coordination");
    expect(event?.coordination).toBe(coordination);
    expect(event?.daughters.map(d => d.nominal.kind)).toEqual(["event", "substance"]);
    expect(event?.daughters.map(d => sign!.tokens.slice(d.nominal.start, d.nominal.end)
      .map(token => token.original).join(""))).toEqual(locale === "en" ? ["food", "milk"] : ["อาหาร", "นม"]);
  });

  it.each([
    ["en", "Take 1 tablet with food or milk every morning"],
    ["th", "กินยา 1 เม็ด พร้อมอาหารหรือนม ทุกเช้า"]
  ] as const)("keeps the independent morning cadence beside the %s substance choice", (locale, text) => {
    const result = parseSig(text, { locale });
    expect(result.fhir[0].timing?.repeat).toMatchObject({ period: 1, periodUnit: "d", when: ["MORN"] });
    expect(result.fhirNext.step?.[0].component?.[0].timing?.repeat).toMatchObject({ when: ["MORN"] });
    expect(result.fhir[0].additionalInstruction?.map(a => a.text)).toEqual(["Take with food or milk"]);
    expect(parseClauseSign(text, { locale })?.synsem.cont.eventSelections?.map(e => e.representation))
      .toEqual(["instruction", "schedule"]);
  });

  it("retains a complete provider material over an overlapping stock timing", () => {
    const text = "Take 1 tablet with food or milk every morning";
    const result = parseSig(text, { locale: "en", instructionConceptMap: {
      "food or milk every morning": { code: "registered-blend", display: "Eight Hour Blend", role: AdviceArgumentRole.Substance }
    } });
    expect(result.fhir[0].timing?.repeat?.when).toBeUndefined();
    expect(result.fhir[0].additionalInstruction?.map(a => a.text)).toEqual(["Take with Eight Hour Blend"]);
  });

  it("keeps the measured offset on breakfast and water on its own instruction", () => {
    const result = parseSig("Take 1 tablet with water 30 minutes before breakfast", { locale: "en" });
    expect(result.fhir).toHaveLength(1);
    expect(result.fhir[0].timing?.repeat).toMatchObject({ when: ["ACM"], offset: 30 });
    expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toEqual(["Take with water"]);
    expect(result.fhirNext.step?.[0].component?.[0].timing?.repeat).toMatchObject({ when: ["ACM"], offset: 30 });
  });

  it("keeps the anatomical target inside the longer ointment nominal", () => {
    const result = parseSig("Apply 1 inch ribbon of ointment inside lower eyelid at bedtime", { locale: "en" });
    expect(result.fhir).toHaveLength(1);
    expect(result.fhir[0]).toMatchObject({ site: { text: "inside lower eyelid" }, route: { text: "ophthalmic" },
      timing: { repeat: { when: ["HS"] } } });
    expect(result.fhirNext.step?.[0].component?.[0]).toMatchObject({
      site: { concept: { text: "inside lower eyelid" } }, route: { text: "ophthalmic" }
    });
  });
});
