import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src";

it.each([
  ["Hold 2 tablets on Monday for 2 doses within 24 hours", "Monday"],
  ["Hold 1 capsule on Friday for 2 doses within 24 hours", "Friday"],
  ["Do not take 1 tablet on Friday for 2 doses within 24 hours", "Friday"]
])("keeps an interior calendar and both limits on the same prohibition in %s", (source, day) => {
  const parsed = parseSig(source);
  for (const p of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)))]) {
    const action = p.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(action.sourceText).toBe(source);
    expect(action.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "time", text: day }),
      expect.objectContaining({ role: "time", text: "for 2 doses", quantity: { value: 2 } }),
      expect.objectContaining({ role: "duration", quantity: { value: 24, unit: "h" } })
    ]));
    expect(p.longText).toContain("for 2 doses");
    expect(p.fhir[0].timing?.repeat).toBeUndefined();
    expect(p.fhir[0].doseAndRate).toBeUndefined();
  }
});

it("preserves the signed pause and its Repeat without scheduling the withheld amount", () => {
  const parsed = parseSig("Hold 1 tablet on Friday for 21 days then stop for 7 days then repeat.");
  for (const p of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)))]) {
    const graph = p.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["hold", "stop", "repeat"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "time", text: "Friday" }));
    expect(graph.actions.slice(0, 2).map(a => a.args.find(x => x.role === "duration")?.quantity?.value)).toEqual([21, 7]);
    expect(graph.relations?.map(r => r.kind)).toEqual(["then", "then"]);
    expect(p.fhir[0].timing?.repeat).toBeUndefined();
    expect(p.fhir[0].doseAndRate).toBeUndefined();
  }
});

it("retains an independently selected external dose, its weekday and both bounds", () => {
  const p = parseSig("Take on Tuesday 2 tablets for 3 doses within 24 hours");
  expect(p.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(2);
  expect(p.fhir[0].timing?.repeat).toMatchObject({
    count: 3, dayOfWeek: ["tue"], boundsDuration: { value: 24, code: "h", comparator: "<=" }
  });
});
