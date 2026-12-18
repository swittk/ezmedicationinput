import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("an empty-stomach state keeps the dose", () => {
  for (const input of [
    "1 tab on an empty stomach",
    "Take 1 tablet daily on an empty stomach",
    "1 tab on an empty stomach in the morning",
    "Take 1 tablet twice daily on an empty stomach for 7 days"
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].additionalInstruction?.map(value => value.text)).toContain("Take on an empty stomach");
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});

it("keeps the dose beside 'without food'", () => {
  const result = parseSig("1 tab without food");
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].additionalInstruction?.map(value => value.text)).toContain("Take without food");
  expect(result.items[0].meta.leftoverText).toBeUndefined();
});

it.each([
  ["Take 1 tablet on an empty stomach", 1],
  ["Apply 1 patch on an empty stomach", 1],
  ["Take 2 tablets on an empty stomach daily", 2],
  ["Take 1 tablet on an empty stomach every 8 hours", 1]
])("keeps the dose of '%s'", (source, value) => {
  const result = parseSig(source);
  expect(result.fhir).toHaveLength(1);
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(value);
  expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toContain("Take on an empty stomach");
  expect(result.meta.leftoverText).toBeUndefined();
});

it.each([
  ["Take 1 tablet on an empty stomach in the morning", ["MORN"]],
  ["Take 1 tablet on an empty stomach at bedtime", ["HS"]],
  ["Take 1 tablet on an empty stomach with water", undefined]
])("keeps the dose of '%s' beside later wording", (source, when) => {
  const result = parseSig(source);
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].timing?.repeat?.when).toEqual(when);
  expect(result.meta.leftoverText).toBeUndefined();
});

it("records 'without food' as advice when a verb carries the dose", () => {
  const result = parseSig("Take 1 tablet without food");
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toContain("Take without food");
  expect(result.meta.leftoverText).toBeUndefined();
});

it.each([
  ["Take 1 tablet in the morning on an empty stomach", ["MORN"]],
  ["Take 1 tablet at bedtime on an empty stomach", ["HS"]],
  ["Take 1 tablet after meals on an empty stomach", ["PC"]],
  ["Take 1 tablet twice daily on an empty stomach", undefined]
])("keeps the dose when time or cadence precedes the state in '%s'", (source, when) => {
  const result = parseSig(source);
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].timing?.repeat?.when).toEqual(when);
  expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toContain("Take on an empty stomach");
  expect(result.meta.leftoverText).toBeUndefined();
});

describe("without food after a cadence", () => {
  it("keeps the dose, cadence and advice", () => {
    const [item] = parseSig("Take 1 tablet twice daily without food").items;
    expect(item?.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item?.fhir.timing?.repeat?.frequency).toBe(2);
    expect(item?.fhir.timing?.repeat?.when).toBeUndefined();
    expect(item?.fhir.additionalInstruction?.map(a => a.text)).toContain("Take without food");
  });
});

describe("without a meal before the cadence", () => {
  it.each(["Take 1 tablet without food twice daily", "Take 1 tablet without meals twice daily", "Take 1 tablet without food daily"])(
    "keeps the dose, cadence and advice in %s", (text) => {
      const [item] = parseSig(text).items;
      expect(item?.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(item?.fhir.timing?.repeat?.frequency).toBeGreaterThan(0);
      expect(item?.fhir.timing?.repeat?.when).toBeUndefined();
      expect(item?.fhir.additionalInstruction?.map(a => a.text)).toContain(text.includes("meals") ? "Take without meals" : "Take without food");
      expect(parseSig(text).meta?.leftoverText).toBeUndefined();
    });
  it("keeps the course after the meal state", () => {
    const [item] = parseSig("Take 1 tablet without food for 5 days").items;
    expect(item?.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item?.fhir.additionalInstruction?.map(a => a.text)).toContain("Take without food");
  });
});

it.each([
  ["1 tab without food at bedtime", { when: ["HS"] }],
  ["1 tab without food in the morning", { when: ["MORN"] }],
  ["Take 1 tablet without food twice daily", { frequency: 2, period: 1, periodUnit: "d" }]
])("keeps dose and timing of '%s'", (source, repeat) => {
  const result = parseSig(source);
  expect(result.fhir).toHaveLength(1);
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].timing?.repeat).toEqual(repeat);
  expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toContain("Take without food");
  expect(result.meta.leftoverText).toBeUndefined();
});

it.each([
  ["1 tab with no food", undefined],
  ["Take 1 tablet with no food at bedtime", { when: ["HS"] }],
  ["1 tab with no meals daily", { frequency: 1, period: 1, periodUnit: "d" }],
  ["Take 1 tablet not with food", undefined],
  ["1 tab not with food bid", { frequency: 2, period: 1, periodUnit: "d" }]
])("reads '%s' as without a meal, not with one", (source, repeat) => {
  const result = parseSig(source);
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].timing?.repeat).toEqual(repeat);
  expect(result.fhir[0].additionalInstruction?.[0]?.text).toMatch(/^Take without /);
  expect(result.meta.leftoverText).toBeUndefined();
});

it.each(["1 tab po bid without food", "Take 1 tablet by mouth twice daily without food", "Take 1 capsule by mouth twice daily without food", "1 tab bid po without food"])(
  "keeps 'without food' after a route in '%s'", source => {
    const result = parseSig(source);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].timing?.repeat).toEqual({ frequency: 2, period: 1, periodUnit: "d" });
    expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toContain("Take without food");
    expect(result.meta.leftoverText).toBeUndefined();
  });

it.each([["1 tab without alcohol bid", "alcohol"], ["1 tab without milk bid", "milk"]])(
  "keeps the dose beside the selected substance in '%s'", (source, substance) => {
    const result = parseSig(source);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].timing?.repeat).toEqual({ frequency: 2, period: 1, periodUnit: "d" });
    expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toContain("Take without " + substance);
    expect(result.meta.leftoverText).toBeUndefined();
  });

it.each([
  ["1 tab without food or alcohol bid", "Take without food or alcohol"],
  ["1 tab without alcohol or milk bid", "Take without alcohol or milk"]
])("keeps the cadence and full exclusion in %s", (source, text) => {
  const result = parseSig(source);
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].timing?.repeat).toEqual({ frequency: 2, period: 1, periodUnit: "d" });
  expect(result.fhir[0].additionalInstruction?.map(value => value.text)).toContain(text);
  expect(result.meta.leftoverText).toBeUndefined();
});

it.each(["1 tab no food bid", "1 tab no meals daily", "Take 1 tablet no food at bedtime"])(
  "never reads a negated meal as a time to take the medication in %s", source => {
    const result = parseSig(source);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].timing?.repeat?.when ?? []).not.toContain("C");
    expect(result.meta.leftoverText).toBeUndefined();
  });

it.each([
  ["1 tab no food bid", { frequency: 2, period: 1, periodUnit: "d" }, "Take without food"],
  ["1 tab no meals daily", { frequency: 1, period: 1, periodUnit: "d" }, "Take without meals"],
  ["Take 1 tablet no food at bedtime", { when: ["HS"] }, "Take without food"]
])("reads a negated meal word in '%s' as taking without it", (source, repeat, advice) => {
  const result = parseSig(source);
  expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(result.fhir[0].timing?.repeat).toEqual(repeat);
  expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toContain(advice);
  expect(result.meta.leftoverText).toBeUndefined();
});

it.each(["1 tab, no food after 8 pm", "1 tab, no food for 2 hours"])("keeps '%s' as a limit on eating", source => {
  const texts = parseSig(source).fhir[0].additionalInstruction?.map(item => item.text);
  expect(texts?.[0]).toMatch(/^Avoid food (after|for) /);
});

it.each(["1 tab daily no food restrictions", "1 tab no food needed", "1 tab no food interactions"])(
  "does not invent advice from '%s'", source => {
    const result = parseSig(source);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].additionalInstruction).toBeUndefined();
    expect(result.meta.leftoverText).toBe(source.slice("1 tab ".length).replace(/^daily /, ""));
  });

describe("a meal prohibition without an owner", () => {
  it.each(["No food.", "No food BID."])("stays a prohibition in %s", (input) => {
    expect(parseSig(input).fhir[0].additionalInstruction?.map(item => item.text)).toEqual(["Avoid food"]);
  });

  it.each(["Take 1 tablet. No food.", "1 tab daily; no food"])(
    "is not attached across a sentence in %s", (input) => {
      expect(JSON.stringify(parseSig(input).fhir[0].additionalInstruction ?? [])).not.toContain("without");
    });
});

it("does not treat the object of an unmeasured Take as a meal for a medication", () => {
  const result = parseSig("Take no food at bedtime");
  expect(result.fhir[0].doseAndRate).toBeUndefined();
  expect(result.fhir[0].additionalInstruction?.map(item => item.text)).not.toContain("Take without food");
});
