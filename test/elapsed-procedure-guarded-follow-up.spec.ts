import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };

it.each([
  { locale: "en", source: "Gargle 15 mL twice daily for 45 seconds. If dizzy then call the clinic.",
    amount: 15, seconds: 45, procedure: "gargle", condition: "404640003" },
  { locale: "th", source: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที; ถ้ามีผื่น แล้วโทรหาแพทย์",
    amount: 10, seconds: 30, procedure: "swish", condition: "271807003" },
  { locale: "en", source: "Rinse 10 mL twice daily for 30 seconds; when pain starts, please call your doctor",
    amount: 10, seconds: 30, procedure: "rinse", condition: "pain starts" }
] as const)("keeps the measured oral cadence separate from independently conditioned counsel: $source", row => {
  const p = parseSig(row.source, { locale: row.locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(form));
    const members = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [medicine] = members;
    expect(medicine.amounts?.map(a => ({ value: a.quantity?.value, unit: a.quantity?.unit })))
      .toEqual([{ value: row.amount, unit: "mL" }]);
    expect(medicine.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(medicine.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(medicine.predicate).toBeUndefined();
    expect(medicine.asNeeded).not.toBe(true);
    const graph = medicine.syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual([row.procedure, "call"]);
    expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
      role: "duration", quantity: { value: row.seconds, unit: "s" }
    }));
    expect(graph?.relations).toHaveLength(1);
    expect(graph?.relations?.[0]).toMatchObject({ toActionIndex: 1,
      condition: row.condition === "pain starts" ? { text: row.condition } : { coding: { code: row.condition } } });
    expect(nextDueDoses(fresh, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: fresh, ...query, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2 * row.amount, unit: "mL" });
  }
});
