import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(source: string, locale: "en" | "th") {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)),
    structuredClone(p.fhirNext)].map(value => importCanonicalCourse(value).stages[0].administrations);
}

for (const [source, locale] of [
  ["Rinse 10 mL twice daily for 30 seconds when pain starts", "en"],
  ["ล้างออก 10 มล วันละ 2 ครั้ง เป็นเวลา 30 วินาที เมื่อเริ่มปวด", "th"]
] as const) {
  it("keeps onset, cadence and local elapsed duration on " + source, () => {
    for (const rows of views(source, locale)) {
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 2 });
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: "22253000" } });
      const actions = row.syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(1);
      expect(actions![0].args.find(a => a.role === AdviceArgumentRole.Duration)?.quantity).toMatchObject({ value: 30, unit: "s" });
    }
  });
}

it("does not turn the measured course length into time spent rinsing", () => {
  for (const [row] of views("Rinse 10 mL twice daily for 5 days.", "en")) {
    expect(row.schedule?.recurrence?.courseLength?.value).toBe(5);
    expect(row.schedule?.recurrence?.courseLength?.unit).toMatch(/^(d|days)$/u);
    expect(row.syntax?.instructionGraph?.actions[0].args.some(a => a.role === AdviceArgumentRole.Duration)).toBe(false);
    expect(row.asNeeded).toBeFalsy();
  }
});

it("leaves an infusion's occurrence duration on its schedule", () => {
  for (const [row] of views("Infuse 10 mL over 30 minutes daily.", "en")) {
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, occurrenceDuration: 30, occurrenceDurationUnit: "min" });
    expect(row.asNeeded).toBeFalsy();
  }
});

it("retains the overt sequel and keeps the second instruction's condition distinct from onset", () => {
  const source = "Rinse 10 mL twice daily for 30 seconds when pain starts, then call your doctor if bleeding continues.";
  for (const [row] of views(source, "en")) {
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse", "call"]);
    expect(graph?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 }),
      expect.objectContaining({ kind: "if", toActionIndex: 1, condition: expect.objectContaining({ text: "bleeding continues" }) })
    ]));
    expect(row.syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: "22253000" } });
  }
});
