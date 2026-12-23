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
    const actions = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations
      .flatMap(row => row.syntax?.instructionGraph?.actions ?? []));
    const rinses = actions.filter(action => action.predicate.lemma === "rinse" || action.predicate.lemma === "rinse_mouth");
    expect(rinses).toHaveLength(1);
    const rinse = rinses[0];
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
  for (const source of [
    "Take 5 mL every morning. Rinse mouth after 30 minutes.",
    "Rinse mouth after 30 minutes. Take 5 mL every morning."
  ]) for (const { elapsed, wire, en, th } of elapsedViews(source)) {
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


it("does not silently select the medicine instead of a rinse with its own offset", () => {
  const parsed = parseSig("Choose one: rinse mouth after 30 minutes or take 5 mL every morning.");
  const query = { ...clock, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const detached = JSON.parse(JSON.stringify(wire));
    expect(() => calculateTotalUnits({ ...query, dosage: detached }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const rows = importCanonicalCourse(detached).stages.flatMap(stage => stage.administrations);
    const medicine = rows.find(row => row.amounts?.[0].quantity?.value === 5);
    const procedure = rows.find(row => row.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "rinse_mouth"));
    expect(medicine?.choice?.groupId).toBeTruthy();
    expect(procedure?.choice?.groupId).toBe(medicine!.choice!.groupId);
    expect(procedure?.choice?.branchId).not.toBe(medicine!.choice!.branchId);
    const selected = (choice: NonNullable<typeof medicine>["choice"]) => ({
      ...query, alternativeChoices: { [choice!.groupId]: choice!.branchId }
    });
    expect(nextDueDoses(detached, selected(procedure!.choice))).toEqual([]);
    expect(calculateTotalUnits({ ...selected(medicine!.choice), dosage: detached }).totalUnits).toBe(35);
  }
});
