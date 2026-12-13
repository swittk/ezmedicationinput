import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each([
  ["en", "Gargle 10 mL BID for 30 seconds before inhaling 2 puffs at 7 pm; then take 1 tablet at 8 pm", "before"],
  ["th", "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที หลังสูด 2 พัฟ เวลา 19.00 น. แล้วกิน 1 เม็ด เวลา 20.00 น.", "after"]
])("keeps the %s rinse, clocked reference and successor distinct", (locale, source, relation) => {
  for (const dosage of views(source, { locale })) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const [rinse, tablet] = stages.map(stage => stage.administrations[0]);
    expect(rinse.amounts).toMatchObject([{ quantity: { value: 10, unit: "mL" } }]);
    expect(rinse.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(rinse.schedule?.recurrence?.clocks).toBeUndefined();
    const graph = rinse.syntax?.instructionGraph;
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: relation, fromActionIndex: 0, toActionIndex: 1 }));
    const inhalation = graph?.actions[1];
    expect(inhalation?.predicate.lemma).toBe("inhale");
    expect(inhalation?.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
      .toMatchObject({ value: 2, unit: "puff" });
    expect(inhalation?.args.filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => arg.normalized))
      .toEqual(["19:00:00"]);
    expect(tablet.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(tablet.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
      .toEqual([["2027-01-01T08:00:00+00:00", 10], ["2027-01-01T20:00:00+00:00", 10]]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 20, unit: "mL" });
  }
});

it("keeps the only cadence on the measured inhalation when the rinse has none", () => {
  const source = "Rinse mouth 15 mL for 30 seconds after inhaling 2 puffs BID, then take 1 tablet every 8 hours";
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const [inhaler, tablet] = stages.map(stage => stage.administrations[0]);
    expect(inhaler.amounts).toMatchObject([{ quantity: { value: 2, unit: "puff" } }]);
    expect(inhaler.schedule?.recurrence?.frequency).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 4, unit: "puff" });
    expect(tablet.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
  }
});

it("keeps a separate PRN on its own phase following a scheduled Activity reference", () => {
  const source = "Gargle 10 mL BID for 30 seconds after inhaling 2 puffs BID, then take 1 tablet every 8 hours PRN pain";
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const [gargle, tablet] = stages.map(stage => stage.administrations[0]);
    expect(gargle.asNeeded).toBeFalsy();
    expect(gargle.syntax?.instructionGraph?.actions[1].args).toContainEqual(
      expect.objectContaining({ role: "time", normalized: "BID" }));
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 20, unit: "mL" });
    expect(tablet.asNeeded).toBe(true);
    expect(tablet.syntax?.prn?.reasons?.map(reason => reason.text)).toEqual(["pain"]);
    expect(tablet.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
  }
});
