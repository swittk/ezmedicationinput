import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const clock = { orderedAt: start, from: start, timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 2 };

function elapsedViews(source: string, locale: "en" | "th" = "en") {
  const p = parseSig(source, { locale });
  const inputs = [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
  return inputs.map(input => {
    const saved = JSON.stringify(input);
    const wire = JSON.parse(saved);
    const row = importCanonicalCourse(wire).stages[0].administrations[0];
    const actions = row.syntax!.instructionGraph!.actions;
    const rinse = actions[actions.length - 1];
    const en = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(wire, "long", { locale: "th", realizationMode: "normalized" });
    const durations = rinse.args.filter(a => a.role === "duration");
    expect(durations).toHaveLength(1);
    const [elapsed] = durations;
    expect(elapsed.relation).toBe("after");
    expect(source.slice(elapsed.span!.start, elapsed.span!.end)).toBe(elapsed.text);
    expect(rinse.args.filter(a => a.role === "time" || a.role === "activity")).toHaveLength(0);
    expect(JSON.stringify(wire)).toBe(saved);
    return { elapsed, wire, en, th };
  });
}

it("renders a postposed Thai rinse delay once in both languages", () => {
  for (const { elapsed, en, th } of elapsedViews("ทาบริเวณที่ปวด ล้างออกหลัง 10 นาที", "th")) {
    expect(elapsed.quantity).toMatchObject({ value: 10, unit: "min" });
    expect(en).toContain("rinse after 10 minutes");
    expect(en.match(/10/g)).toHaveLength(1);
    expect(th).toMatch(/หลัง\s*10 นาที/);
    expect(th.match(/10/g)).toHaveLength(1);
  }
});

it("keeps the mouth rinse delay separate from the morning medicine", () => {
  for (const { elapsed, wire, en, th } of elapsedViews("Take 5 mL every morning. Rinse mouth after 30 minutes.")) {
    expect(elapsed.quantity).toMatchObject({ value: 30, unit: "min" });
    expect(en).toContain("Rinse mouth after 30 minutes");
    expect(th).toMatch(/หลัง\s*30 นาที/);
    expect(nextDueDoses(wire, clock)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...clock, dosage: wire, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("binds both endpoints of a rinse delay to the same governor", () => {
  for (const { elapsed, en, th } of elapsedViews("Wash off after 10 to 15 minutes.")) {
    expect(elapsed.quantity).toMatchObject({ range: { low: 10, high: 15 }, unit: "min" });
    expect(en).toBe("Rinse after 10-15 minutes.");
    expect(th).toMatch(/หลัง\s*10-15 นาที/);
  }
});
