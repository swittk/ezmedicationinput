import { describe, expect, it } from "vitest";
import {
  parseSig, toFhirR5Dosages, formatSig, importCanonicalCourse, nextDueDoses, calculateTotalUnits,
  FhirPeriodUnit, EventTiming
} from "../src/index";

const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, wire(toFhirR5Dosages(p.fhir, p.course)), wire(p.fhirNext)];
}
const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationUnit: FhirPeriodUnit.Day, durationValue: 14, eventClock: { HS: "22:00", MORN: "08:00" }
};
const initial = "Take 1 tablet in the morning and at bedtime";

describe("Relative event exceptions and clock limits", () => {
  it.each(["bedtime dose", "dose before sleep", "dose before bedtime"])(
    "removes only the %s on Mondays", exception => {
      for (const dosage of views(initial + " every Monday except the " + exception)) {
        expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(2);
      }
    });

  it.each(["sleep", "bedtime"])("removes the dose before %s only from the successor", event => {
    const source = initial + " for 7 days, then take 2 tablets at the same times except the dose before " + event;
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations[0].schedule?.recurrence?.anchors))
        .toEqual([[EventTiming.Morning, EventTiming["Before Sleep"]], [EventTiming.Morning]]);
      expect(nextDueDoses(dosage, { ...query, from: "2027-01-11T00:00:00Z" }))
        .toEqual(["2027-01-11T08:00:00+00:00", "2027-01-12T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(28);
    }
  });

  it.each(["bedtime", "sleep"])("keeps an unsupported exclusion after %s unresolved", event => {
    const source = initial + " every Monday except the dose after " + event;
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label, label).toMatch(new RegExp("except the dose after " + event, "iu"));
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrow();
    }
  });

  it.each(["", " and after 06:00"])("keeps the mixed-unit clock window%s before another option", extra => {
    const phrase = "45 minutes to 1 hour before 08:00" + extra + " or 20 minutes after 17:00";
    for (const dosage of views("Reinsert the ring " + phrase)) {
      const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax!.instructionGraph!;
      const limits = graph.actions[0].args[1].clockAlternatives!;
      expect(limits[0].time).toBe("08:00:00");
      expect(limits[0].quantity).toBeUndefined();
      expect(limits[0].and).toEqual(extra ? [{ relation: "after", time: "06:00:00" }] : undefined);
      expect(limits[1]).toMatchObject({ relation: "after", time: "17:00:00", quantity: { value: 20, unit: "min" } });
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(phrase);
    }
  });

  it("keeps the authored range alongside its first structured clock in a conjunction", () => {
    const phrase = "45 minutes to 1 hour before 08:00";
    for (const dosage of views("Reinsert the ring " + phrase + " and after 06:00")) {
      const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax!.instructionGraph!;
      const limits = graph.actions[0].args.slice(1);
      expect(limits).toMatchObject([
        { relation: "before", text: phrase, normalized: "08:00:00" },
        { relation: "after", normalized: "06:00:00" }
      ]);
      expect(limits[0].quantity).toBeUndefined();
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(phrase);
    }
  });
});
