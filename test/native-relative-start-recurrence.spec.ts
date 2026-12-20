import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const settings = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };

describe("elapsed start and local recurrence have independent native roles", () => {
  it.each([
    ["Take 1 tablet after 6 hours", 1, ["06:00"], undefined],
    ["Take 2 tablets after 30 minutes every 8 hours", 2, ["00:30", "08:30", "16:30"], undefined],
    ["Take 1 tablet in 6 hours", 1, ["06:00"], undefined],
    ["Take 1 tablet in 3 hours every 5 hours", 1, ["03:00", "08:00", "13:00"], undefined],
    ["Instill 2 drops in the right eye after 2 hours every 4 hours", 2, ["02:00", "06:00", "10:00"], "1290032005"],
    ["Instill 2 drops in the right eye in 2 hours every 4 hours", 2, ["02:00", "06:00", "10:00"], "1290032005"],
  ] as const)("keeps the amount and occurrence timing in %s", (text, amount, times, siteCode) => {
    const result = parseSig(text);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const copy = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity?.value).toBe(amount);
      if (siteCode) expect(rows[0].target?.coding?.[0]?.code).toBe(siteCode);
      expect(nextDueDoses(copy, { ...settings, limit: times.length })).toEqual(
        times.map(time => "2027-01-01T" + time + ":00+00:00"));
    }
  });

  it("keeps a delayed predecessor and an independently scheduled track across a dated replacement", () => {
    const text = "Instill 1 drop OD in 6 hours every 6 hours, then instill 2 drops OD on 2027-01-02 at 08:00; instill 1 drop OS daily at 09:00";
    const result = parseSig(text);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const copy = JSON.parse(JSON.stringify(wire));
      const opts = { ...settings, from: "2027-01-02T00:00:00Z" };
      expect(nextDueDoses(copy, { ...opts, limit: 5 })).toEqual([
        "2027-01-02T00:00:00+00:00", "2027-01-02T06:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T09:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: copy, ...opts, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(5);
    }
  });

  it("inherits the infusion method while keeping the first runtime and second start local", () => {
    const result = parseSig("Infuse 100 mL over 30 minutes now, then 200 mL in 2 hours from now");
    expect(result.meta.leftoverText).toBeFalsy();
    for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => [row.method?.coding?.[0]?.code, row.amounts?.[0]?.quantity?.value,
        row.schedule?.recurrence?.occurrenceDuration, row.delayMinutes])).toEqual([
        ["764794000", 100, 30, undefined],
        ["764794000", 200, undefined, 120]
      ]);
      expect(rows[0].schedule?.recurrence?.occurrenceDurationUnit).toBe("min");
      expect(nextDueDoses(wire, { ...settings, limit: 3 })).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00"
      ]);
    }
  });

  it("does not turn an infusion's duration into its delay", () => {
    const result = parseSig("Infuse 100 mL over 6 hours every 24 hours");
    for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const copy = JSON.parse(JSON.stringify(wire));
      const row = importCanonicalCourse(copy).stages[0].administrations[0];
      expect(row.schedule?.recurrence).toMatchObject({ occurrenceDuration: 6, occurrenceDurationUnit: "h", period: 24, periodUnit: "h" });
      expect(nextDueDoses(copy, { ...settings, limit: 2 })).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-02T00:00:00+00:00"
      ]);
    }
  });
  it.each(["over", "for"])("binds a separate infusion runtime with %s", relation => {
    const result = parseSig("Infuse 500 mL in 2 hours, " + relation + " 30 minutes");
    expect(result.meta.leftoverText).toBeFalsy();
    for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const copy = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 500, unit: "mL" });
      expect(rows[0].schedule?.recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(nextDueDoses(copy, { ...settings, limit: 2 })).toEqual(["2027-01-01T02:00:00+00:00"]);
    }
  });

});
