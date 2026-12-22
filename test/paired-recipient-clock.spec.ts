import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

it.each([false, true])("resolves a trailing clock for the new pair of recipients (local clock %s)", local => {
  const source = "Instill 1 drop in both eyes daily at 08:00 for 2 days, then instill 2 drops in the right eye" +
    (local ? " at 18:00" : "") + " and 1 drop in the left eye daily at 20:00";
  const parsed = parseSig(source);
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const start = "2026-12-04T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 4 };
  const right = local ? "18:00" : "20:00";
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => [member.amounts?.[0]?.quantity?.value, member.schedule?.recurrence?.clocks]))
      .toEqual([[1, ["08:00:00"]], [2, [right + ":00"]], [1, ["20:00:00"]]]);
    expect(nextDueDoses(input, query)).toEqual([
      "2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00",
      "2026-12-06T" + right + ":00+00:00", "2026-12-06T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "drop" });
    const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(thai.match(/20:00/g)).toHaveLength(local ? 1 : 2);
    expect(english.match(/8:00 pm/g)).toHaveLength(local ? 1 : 2);
    expect(JSON.stringify(input)).toBe(saved);
  }
});


it.each(["; ", ". "])("retains a dated pair's shared Clock before another measured eye instruction: %s", mark => {
  const source = "From 4 December 2026, instill 1 drop in both eyes daily at 08:00, then from 5 December 2026 " +
    "instill 3 drops in the left eye and 2 drops in the right eye daily at 17:00" + mark +
    "instill 1 drop OS daily at 10:00 starting 2026-12-05";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const query = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-05T00:00:00Z", timeZone: "UTC", limit: 4 };
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(original));
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => [a.target?.coding?.[0].code, a.amounts?.[0].quantity?.value, a.schedule?.recurrence?.clocks]))
      .toEqual([["40638003", 1, ["08:00:00"]], ["1290031003", 3, ["17:00:00"]],
        ["1290032005", 2, ["17:00:00"]], ["1290031003", 1, ["10:00:00"]]]);
    expect(nextDueDoses(input, query)).toEqual(["2026-12-05T08:00:00+00:00", "2026-12-05T10:00:00+00:00",
      "2026-12-05T17:00:00+00:00", "2026-12-05T17:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 8, unit: "drop" });
  }
});
