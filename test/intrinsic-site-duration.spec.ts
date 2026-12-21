import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(s => s.administrations));
}

it.each([
  ["Wash hands for 30 seconds", "hands", "for 30 seconds", 30, "s"],
  ["ล้างมือ 30 วินาที", "มือ", "30 วินาที", 30, "s"],
  ["Wash the wound for 5 minutes", "the wound", "for 5 minutes", 5, "min"],
  ["ล้างแผลนาน 5 นาที", "แผล", "นาน 5 นาที", 5, "min"],
] as const)("keeps the complete Site and elapsed quantity of %s", (text, site, duration, value, unit) => {
  for (const rows of views(text)) {
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.schedule?.recurrence).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [
      { role: "site", text: site }, { role: "duration", text: duration, quantity: { value, unit } }
    ] }]);
  }
});

it("retains each original care step and does not carry its interval to the next site", () => {
  for (const rows of views("Wash hands for 30 seconds then wash the wound for 5 minutes")) {
    expect(rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).map(a =>
      [a.predicate.lemma, a.args[0].text, a.args[1].quantity])).toEqual([
      ["wash", "hands", { value: 30, unit: "s" }], ["wash", "the wound", { value: 5, unit: "min" }]
    ]);
  }
});

it.each(["Wash hands for 30 seconds then apply 1 g to the wound daily",
  "ล้างแผลนาน 5 นาที แล้วทา 1 กรัม วันละครั้ง"])("keeps the application separate from the wash time in %s", text => {
  for (const rows of views(text)) {
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(row.target?.text).toBe("wound");
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" },
      args: [{ role: "site" }, { role: "duration" }] }]);
  }
});

it("keeps an authored range and preserves negative force on a separate prohibition", () => {
  for (const rows of views("Wash hands for 10-20 seconds"))
    expect(rows[0].syntax?.instructionGraph?.actions[0].args[1].quantity).toEqual({ range: { low: 10, high: 20 }, unit: "s" });
  for (const rows of views("Do not wash hands for 30 seconds"))
    expect(rows[0].syntax?.instructionGraph?.actions[0]).toMatchObject({ predicate: { lemma: "wash" }, polarity: "negate",
      args: [{ role: "site" }, { role: "duration", quantity: { value: 30, unit: "s" } }] });
});
