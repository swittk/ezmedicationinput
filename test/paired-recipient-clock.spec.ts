import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";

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
