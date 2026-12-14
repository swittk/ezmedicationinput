import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("selected Event administration cadence", () => {
  it.each([
    ["Rinse mouth with 15 mL warm water after inhaling 2 puffs BID", 2, "puff"],
    ["Rinse mouth after inhaling 2 puffs twice daily", 2, "puff"],
    ["Shake well before instilling 1 drop BID", 1, "drop"],
    ["Shake well before taking 5 mL BID", 5, "mL"],
    ["บ้วนปากหลังสูด 2 พัฟ วันละ 2 ครั้ง", 2, "puff"],
    ["ล้างมือก่อนหยอดยา 1 หยด วันละ 2 ครั้ง", 1, "drop"]
  ] as const)("executes and displays the promoted recurrence once for %s", (source, value, unit) => {
    const parsed = parseSig(source);
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
    const selected = parseClauseSign(source)!.synsem;
    const nominal = selected.cont.eventSelections?.find(event => event.daughters[0].nominal.action)?.daughters[0].nominal;
    const local = nominal?.action?.args.find(arg => arg.role === "time");
    expect(local?.span).toBeDefined();
    expect(nominal?.actionSynsem?.valence.temporal?.recurrenceRanges).toContain(local?.span);
    expect(selected.valence.instructionActions?.some(frame => frame.args.indexOf(local!) >= 0)).toBe(false);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value, unit });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).match(/twice daily/giu)).toHaveLength(1);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }).match(/วันละ 2 ครั้ง/gu)).toHaveLength(1);
      expect(nextDueDoses(view, { ...query, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: value * 4, unit });
    }
  });

  it("retains another Action's cadence when that Action remains a reference", () => {
    const parsed = parseSig("Gargle 10 mL BID for 30 seconds after inhaling 2 puffs TID, then spit out");
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.syntax?.instructionGraph?.actions[1].args).toContainEqual(expect.objectContaining({ role: "time", text: "TID" }));
      const preview = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(preview.match(/วันละ 3 ครั้ง/gu)).toHaveLength(1);
      expect(preview.match(/วันละ 2 ครั้ง/gu)).toHaveLength(1);
    }
  });

  it.each([
    ["Rinse mouth after inhaling 2 puffs every 12 hours", "every 12 hours", "ทุก 12 ชั่วโมง"],
    ["Rinse mouth after inhaling 2 puffs BID at 08:00 and 20:00", "twice daily", "วันละ 2 ครั้ง"]
  ])("preserves separate clock and interval facts for %s", (source, en, th) => {
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).split(en)).toHaveLength(2);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }).split(th)).toHaveLength(2);
      if (source.includes("08:00")) expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
      else expect(member.schedule?.recurrence).toMatchObject({ period: 12, periodUnit: "h" });
    }
  });
});
