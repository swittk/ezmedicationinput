import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Do not rub the eye twice daily or use 2 drops.", "rub", "drop"],
  ["Do not shake the bottle twice daily or use 2 mL.", "shake", "mL"],
  ["Do not use twice daily or use 2 puffs.", "use", "puff"],
  ["Take 1 tablet daily. Do not wash hands twice daily or use 2 drops.", "wash", "drop"]
])("leaves the recurrence on the first warning and the measure on its peer in %s", (source, first, unit) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (first === "wash") {
      expect(row.amounts?.map(a => a.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    } else {
      expect(row.amounts?.length ?? 0).toBe(0);
      expect(row.schedule).toBeUndefined();
    }
    const actions = row.syntax?.instructionGraph?.actions ?? [];
    expect(actions).toMatchObject([
      { predicate: { lemma: first }, polarity: "negate" },
      { predicate: { lemma: "use" }, polarity: "negate", polaritySource: "shared",
        args: [{ role: "amount", quantity: { value: 2, unit } }] }
    ]);
    expect(actions[0].args.filter(a => a.role === "time")).toMatchObject([{ text: "twice daily" }]);
    expect(actions[0].args.some(a => a.role === "amount")).toBe(false);
  }
});
