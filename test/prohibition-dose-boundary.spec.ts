import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
  eventClock: { HS: "22:00" }, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };

function views(source: string, locale: "en" | "th" = "en") {
  const result = parseSig(source, { locale });
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

it.each([
  ["do not apply a new patch", "daily"],
  ["do not apply Zorbix", "twice daily"],
  ["do not remove the patch", "daily"],
  ["do not apply the gel", "every 12 hours for 3 days"],
  ["do not apply 1 patch", "daily"]
])("binds a local recurrence after %s %s", (command, time) => {
  for (const input of views("Take 1 tablet now, " + command + " " + time)) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
    const action = members[0].syntax?.instructionGraph?.actions[0];
    expect(action?.polarity).toBe("negate");
    expect(action?.args[1]).toMatchObject({ role: "time", text: time.split(" for ")[0] });
    if (time.includes(" for ")) expect(action?.args[2]).toMatchObject({
      role: "duration", quantity: { value: 3, unit: "d" }
    });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("immediately. Do not ");
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("keeps a Thai warning's entire time off the initial tablet", () => {
  const source = "กิน 1 เม็ดทันที แล้วห้ามแปะแผ่นใหม่ ทุก 12 ชั่วโมง เป็นเวลา 3 วัน";
  for (const input of views(source, "th")) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0]).toMatchObject({ polarity: "negate", args: [
      { role: "object", text: "แผ่นใหม่" }, { role: "time", quantity: { value: 12, unit: "h" } },
      { role: "duration", quantity: { value: 3, unit: "d" } }
    ] });
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ห้ามแปะแผ่นใหม่ ทุก 12 ชั่วโมง เป็นเวลา 3 วัน");
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

const prefix = "Take 1 tablet now, do not apply a new patch every 12 hours";
it("does not move a prohibited interval onto a later untimed dose", () => {
  for (const input of views(prefix + " then take 2 tablets")) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(2);
    for (const stage of stages) expect(stage.administrations[0].schedule?.recurrence?.period).toBeUndefined();
    expect(stages[1].administrations[0].amounts?.[0].quantity?.value).toBe(2);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: input, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  { change: "resume 1 tablet", amount: 1 }, { change: "increase to 3 tablets", amount: 3 },
  { change: "take 2 tablets", amount: 2 }
])("keeps the later cadence inside the new phase for $change", ({ change, amount }) => {
  for (const input of views(prefix + ", then " + change + " daily")) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(2);
    expect(stages[0].administrations[0].schedule?.recurrence?.frequency).toBeUndefined();
    const next = stages[1].administrations[0];
    expect(next.amounts?.[0].quantity?.value).toBe(amount);
    expect(next.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1 + 2 * amount, unit: "tab" });
  }
});
