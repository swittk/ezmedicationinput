import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("Measured second dose after a timed application", () => {
  const first = "Apply cream to the wound in the morning";
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2 };

  it("leaves the tablet off the morning application and keeps the evening route unspecified", () => {
    const parsed = parseSig(first + " and 1 tablet in the evening", { locale: "en" });
    expect(parsed.count).toBe(2);
    for (const input of [
      parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)
    ]) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      const [application, tablet] = members;
      expect(application).toMatchObject({
        method: { text: "Apply" }, target: { text: "wound" }, route: { text: "topical" },
        schedule: { recurrence: { anchors: ["MORN"] } }
      });
      expect(application.amounts ?? []).toHaveLength(0);
      const frame = application.syntax!.instructionGraph!.actions[0];
      expect(frame.span.end).toBe(first.length);
      expect(frame.args.map(arg => arg.role)).toEqual(["material", "site", "time"]);
      expect(tablet.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(tablet.schedule?.recurrence?.anchors).toEqual(["EVE"]);
      expect(tablet.target).toBeUndefined();
      expect(tablet.route).toBeUndefined();
      expect(tablet.method).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en" })).toMatch(/cream.*wound.*morning.*Use 1 tablet in the evening/i);
      expect(formatSig(input, "long", { locale: "th" })).toMatch(/ทาครีม.*แผล.*ตอนเช้า.*1 เม็ด.*ตอนเย็น/);
      expect(nextDueDoses(input, query).map(t => t.slice(11, 16))).toEqual(["08:00", "19:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it("retains the application method and site for a compatible mass", () => {
    const parsed = parseSig(first + " and 2 g in the evening", { locale: "en" });
    const [morning, evening] = parsed.meta.canonical.course!.stages[0].administrations;
    expect(morning.amounts ?? []).toHaveLength(0);
    expect(evening).toMatchObject({
      amounts: [{ quantity: { unit: "g", value: 2 } }], target: { text: "wound" },
      method: { text: "Apply" }, route: { text: "topical" },
      schedule: { recurrence: { anchors: ["EVE"] } }
    });
  });

  it("keeps an explicit second method and its route", () => {
    const parsed = parseSig(first + " and take 1 tablet in the evening", { locale: "en" });
    const evening = parsed.meta.canonical.course!.stages[0].administrations[1];
    expect(evening.method?.text).toBe("Take");
    expect(evening.route?.text).toBe("by mouth");
    expect(evening.target).toBeUndefined();
  });
});
