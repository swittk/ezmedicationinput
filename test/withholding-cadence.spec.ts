import { describe, expect, it } from "vitest";
import { fromFhir, parseSig } from "../src/index";

describe("prohibition cadence remains local advice", () => {
  it.each([
    ["Do not take 1 tablet daily", "daily", "en"],
    ["Do not take 1 tablet every day for 5 days", "every day", "en"],
    ["Do not take 1 tablet twice daily", "twice daily", "en"],
    ["Do not take 1 tablet every 4-6 hours", "every 4-6 hours", "en"],
    ["Do not take more than 1 tablet daily", "daily", "en"],
    ["ห้ามกิน 1 เม็ด วันละครั้ง", "วันละครั้ง", "th"],
    ["Clean skin before rinse with warm water and clean face before rinse with clean water then do not take 1 tablet daily", "daily", "en"]
  ])("keeps %s out of executable repeat and dose", (source, phrase, locale) => {
    const parsed = parseSig(source, { locale });
    for (const result of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale })]) {
      const graph = result.meta.canonical.clauses[0].instructionGraph!;
      const target = graph.actions.find(a => a.predicate.lemma === "take")!;
      expect(target.polarity).toBe("negate");
      expect(target.args.find(a => a.role === "time")?.text).toBe(phrase);
      expect(result.fhir[0].timing?.repeat).toBeUndefined();
      expect(result.fhir[0].doseAndRate).toBeUndefined();
      expect(result.longText).not.toContain("Use the medication");
    }
  });

  it("retains the positive sibling once and the prohibition's independent cadence", () => {
    const result = parseSig("Take 2 tablets daily then do not take 1 tablet twice daily", { locale: "en" });
    expect(result.fhir).toHaveLength(1);
    expect(result.fhir[0].timing?.repeat?.frequency).toBe(1);
    expect(result.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(result.longText).toContain("Do not take 1 tablet twice daily");
  });

  it("preserves the bounded withholding Time and Duration as separate arguments", () => {
    const result = parseSig("Do not take 1 tablet daily for 5 days", { locale: "en" });
    const target = result.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(target.args.map(a => [a.role, a.text])).toEqual([
      ["amount", "1 tablet"], ["time", "daily"], ["duration", "for 5 days"]
    ]);
    expect(result.fhir[0].timing?.repeat).toBeUndefined();
  });
});

it.each([
  ["2-3 times daily", "frequency/d", { range: { low: 2, high: 3 } }],
  ["every 4-6 hours", "recurrence-interval", { range: { low: 4, high: 6 }, unit: "h" }]
] as const)("keeps the negative Time quantity in %s without creating a positive repeat", (phrase, normalized, quantity) => {
  const parsed = parseSig("Do not take 1 tablet " + phrase, { locale: "en" });
  for (const result of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" })]) {
    const action = result.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(action.polarity).toBe("negate");
    expect(action.args.find(a => a.role === "time")).toMatchObject({ normalized, quantity, text: phrase });
    expect(result.fhir[0].timing?.repeat).toBeUndefined();
    expect(result.fhir[0].doseAndRate).toBeUndefined();
  }
});

it("retains withholding without an explicit negative particle", () => {
  const result = parseSig("Hold 1 tablet twice daily", { locale: "en" });
  const target = result.meta.canonical.clauses[0].instructionGraph!.actions[0];
  expect(target.predicate.lemma).toBe("hold");
  expect(target.args.find(a => a.role === "time")?.text).toBe("twice daily");
  expect(result.fhir[0].timing?.repeat).toBeUndefined();
});
