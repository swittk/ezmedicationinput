import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

it.each([false, true])("retains both locally timed recipients of a dated replacement (separate dose: %s)", separate => {
  const parsed = parseSig("From 4 December 2026, instill 1 drop in both eyes daily at 08:00, " +
    "then from 5 December 2026 instill 2 drops in the right eye at 18:00 and 1 drop in the left eye daily at 20:00" +
    (separate ? "; instill 1 drop OS daily at 10:00 starting 2026-12-05" : ""));
  expect(parsed.meta.leftoverText).toBeUndefined();
  const query = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-05T00:00:00Z", timeZone: "UTC", limit: separate ? 4 : 3 };
  for (const raw of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const saved = JSON.parse(JSON.stringify(raw));
    const rows = importCanonicalCourse(saved).stages.flatMap(s => s.administrations);
    const expected = [["40638003", 1, "08:00:00"], ["1290032005", 2, "18:00:00"], ["1290031003", 1, "20:00:00"]];
    if (separate) expected.push(["1290031003", 1, "10:00:00"]);
    expect(rows.map(a => [a.target?.coding?.[0].code, a.amounts?.[0]?.quantity?.value, a.schedule?.recurrence?.clocks?.[0]])).toEqual(expected);
    expect(nextDueDoses(saved, query)).toEqual((separate ? ["08", "10", "18", "20"] : ["08", "18", "20"])
      .map(h => "2026-12-05T" + h + ":00:00+00:00"));
    expect(calculateTotalUnits({ dosage: saved, ...query, from: query.orderedAt, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "drop" });
    expect(calculateTotalUnits({ dosage: saved, ...query, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: separate ? 6 : 5, unit: "drop" });
  }
});

it("does not turn the separately guarded dated replacement into mandatory eye drops", () => {
  const parsed = parseSig("From 4 December 2026, instill 1 drop in both eyes daily at 08:00, " +
    "then if dizzy, from 5 December 2026 instill 2 drops in the right eye at 18:00 and 1 drop in the left eye daily at 20:00");
  const q = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-05T00:00:00Z", timeZone: "UTC", limit: 4,
    evaluateCondition: () => false };
  for (const raw of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(raw));
    // Unresolved timing may prevent execution. If executable, the denied
    // replacement cannot add either its visits or its three drops.
    let due: string[] | undefined;
    let supply: number | undefined;
    try { due = nextDueDoses(dosage, q); } catch (error) { expect(String(error)).toMatch(/timing|treatment-start offset/i); }
    try { supply = calculateTotalUnits({ dosage, ...q, durationValue: 1, durationUnit: "d" }).totalUnits; }
    catch (error) { expect(String(error)).toMatch(/timing|treatment-start offset/i); }
    expect(due?.some(d => /T(18|20):00:00/.test(d)) ?? false).toBe(false);
    if (supply !== undefined) expect(supply).toBeLessThanOrEqual(2);
  }
});
