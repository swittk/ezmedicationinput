import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";

const pair = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00";

it("keeps the individual clocks and weekday holds when a warning closes the course", () => {
  const parsed = parseSig(pair + " daily for 7 days. Skip the drops in the left eye on Mondays. " +
    "Skip the drops in the right eye on Fridays. May cause drowsiness.", { locale: "en" });
  const start = "2026-11-23T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 20 };
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(m => [m.target?.text, m.amounts?.[0]?.quantity?.value,
      m.schedule?.recurrence?.clocks, m.excludedWeekdays])).toEqual([
      ["right eye", 1, ["08:00:00"], ["fri"]],
      ["left eye", 1, ["20:00:00"], ["mon"]]
    ]);
    const due = nextDueDoses(input, query);
    expect(due).toHaveLength(12);
    expect(due.filter(t => t.startsWith("2026-11-23"))).toEqual(["2026-11-23T08:00:00+00:00"]);
    expect(due.filter(t => t.startsWith("2026-11-27"))).toEqual(["2026-11-27T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 12, unit: "drop" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("May cause drowsiness");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("อาจทำให้ง่วงซึม");
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it("keeps a further authored clock available to its own recipient", () => {
  const parsed = parseSig(pair + " and at 22:00 daily.", { locale: "en" });
  const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(members.map(m => [m.target?.text, m.schedule?.recurrence?.clocks])).toEqual([
    ["right eye", ["08:00:00"]],
    ["left eye", ["20:00:00", "22:00:00"]]
  ]);
});
