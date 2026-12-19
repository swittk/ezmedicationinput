import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
const rinse = "Rinse 10 mL twice daily for 30 seconds when pain starts";
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext];
}

it.each([
  { tail: ", then take 1 tablet.", value: 1, unit: "tab", staged: true },
  { tail: " then take 1 tablet.", value: 1, unit: "tab", staged: true },
  { tail: ", then swallow 5 mL of the solution.", value: 5, unit: "mL", staged: true },
  { tail: ", take 1 tablet.", value: 1, unit: "tab", staged: false }
])("keeps the onset, duration and cadence with the measured rinse before $tail", ({ tail, value, unit, staged }) => {
  for (const view of views(rinse + tail)) {
    const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages.map(stage => stage.administrations.length)).toEqual(staged ? [1, 1] : [2]);
    const first = course.stages[0].administrations[0];
    const second = staged ? course.stages[1].administrations[0] : course.stages[0].administrations[1];
    expect(first.amounts?.[0]?.quantity).toMatchObject({ value: 10, unit: "mL" });
    expect(first.syntax?.prn?.reason).toMatchObject({ text: "pain", triggerPhase: "onset" });
    expect(first.asNeeded).toBe(true);
    expect(first.schedule?.recurrence?.frequency).toBe(2);
    expect(first.syntax?.instructionGraph?.actions[0].args).toContainEqual(
      expect.objectContaining({ role: "duration", text: "for 30 seconds" }));
    expect(second.amounts?.[0]?.quantity).toMatchObject({ value, unit });
    expect(second.asNeeded).toBeUndefined();
    expect(second.schedule?.recurrence?.frequency).toBeUndefined();
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("เมื่อเริ่มปวด")).toHaveLength(2);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
    const supply = () => calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
    if (staged) {
      // No cutover is specified. The two-day maximum covers the first stage only.
      const result = supply();
      expect(result).toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "maximum" });
      expect(result.explanation).toContain("without a stated cutover");
    } else expect(supply).toThrow(/frequency or dosing time/i);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("keeps the preparation and the dose it supplies in one administration", () => {
  for (const view of views("Dissolve 1 tablet in 10 mL of water when pain starts, then take 1 tablet.")) {
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].syntax?.prn?.reason?.triggerPhase).toBe("onset");
    expect(nextDueDoses(view, query)).toEqual([]);
  }
});

it.each([
  ["Instill 1 drop in each eye as needed for dryness, 2 puffs daily.", "drop", "puff"],
  ["Take 1 tablet as needed for nausea, 2 puffs daily.", "tab", "puff"],
  ["รับประทาน 1 เม็ด เมื่อมีอาการคลื่นไส้, 2 เม็ด วันละครั้ง", "tab", "tab"]
])("keeps the optional dose separate from the following daily amount: %s", (source, first, next) => {
  for (const wire of views(source)) {
    const fresh = JSON.parse(JSON.stringify(wire));
    const stages = importCanonicalCourse(fresh).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [optional, daily] = stages[0].administrations;
    expect(optional.amounts?.[0].quantity).toMatchObject({ value: 1, unit: first });
    expect(optional.asNeeded).toBe(true);
    expect(optional.schedule?.recurrence).toBeUndefined();
    expect(daily.amounts?.[0].quantity).toMatchObject({ value: 2, unit: next });
    expect(daily.asNeeded).not.toBe(true);
    if (next === "puff") expect(daily.route?.text).toBe("inhalation");
    expect(nextDueDoses(fresh, query)).toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
  }
});

it("keeps a registered reason on its optional dose before an independently clocked amount", () => {
  const source = "Take 1 tablet as needed for evening use, 2 puffs at 8 am.";
  const p = parseSig(source, { prnReasonMap: { "evening use": {
    text: "evening use", coding: { system: "urn:clinic", code: "RX9", display: "Registered indication" }
  } } });
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const fresh = JSON.parse(JSON.stringify(wire));
    const [first, second] = importCanonicalCourse(fresh).stages[0].administrations;
    expect(first.syntax?.prn?.reasons?.[0]?.coding?.code).toBe("RX9");
    expect(first.schedule?.recurrence).toBeUndefined();
    expect(second.route?.text).toBe("inhalation");
    expect(second.asNeeded).not.toBe(true);
    expect(nextDueDoses(fresh, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
  }
});
