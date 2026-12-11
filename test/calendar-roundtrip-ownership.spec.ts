import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, nextDueDoses, parseSig } from "../src";

it("retains a complete Friday exception without replaying both schedules on the morning row", () => {
  const friday = "2026-01-09T00:00:00Z";
  const query = { from: friday, orderedAt: friday, timeZone: "UTC" };
  for (const all of [true, false]) {
    const source = "Take 1 tablet at 08:00 and 20:00; skip " +
      (all ? "both doses" : "the evening dose") + " on Fridays.";
    const parsed = parseSig(source);
    const rows = JSON.parse(JSON.stringify(parsed.fhir));
    expect(rows).toHaveLength(all ? 1 : 2);
    for (const locale of ["en", "th"]) {
      const options = { locale, realizationMode: "roundtrip" as const };
      expect(formatSig(rows, "long", options)).toBe(source);
      const morning = formatSig(rows[0], "long", options);
      if (all) expect(morning).toBe(source);
      else {
        expect(morning).toContain(locale === "en" ? "8:00 am" : "08:00");
        expect(morning).not.toMatch(/20:00|8:00 pm/u);
      }
    }
    for (const dosage of [parsed.meta.canonical.course!, rows, JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual(all
        ? ["2026-01-10T08:00:00+00:00", "2026-01-10T20:00:00+00:00"]
        : ["2026-01-09T08:00:00+00:00", "2026-01-10T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: all ? 0 : 1, unit: "tab" });
    }
  }
});
