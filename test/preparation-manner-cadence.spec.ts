import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole } from "../src/types";

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", durationValue: 7, durationUnit: "d"
} as const;

it("keeps the shaking manner and its frequency separate from the daily 5 mL", () => {
  for (const source of ["Shake well twice daily and take 5 mL once daily",
    "Shake bottle well twice daily and take 5 mL once daily"]) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const action = member.syntax?.instructionGraph?.actions[0];
      expect(action?.predicate.lemma).toBe("shake");
      expect(action?.args.slice(-2)).toMatchObject([
        { role: "manner", conceptId: "thoroughly" },
        { role: "time", normalized: "BID", text: "twice daily" }
      ]);
      expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("thoroughly twice daily and take 5 mL orally once daily");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ให้ทั่ววันละ 2 ครั้ง");
    }
  }
});

it("retains the Thai shaking frequency when the bottle and its manner are both selected", () => {
  for (const input of views(parseSig("เขย่าขวดให้ดีวันละสองครั้งและทา 1 กรัมวันละครั้ง"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "container", conceptId: "bottle" }, { role: "manner", conceptId: "thoroughly" },
      { role: "time", normalized: "BID", span: { start: 13, end: 26 } }
    ]);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เขย่าขวดให้ทั่ววันละสองครั้ง");
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "g" });
  }
});

it("keeps a container activity without an expressed object independent of a later dose", () => {
  for (const input of views(parseSig("Shake twice daily and apply 1 g daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "time", normalized: "BID", span: { start: 6, end: 17 } }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "g" });
  }
});

it("keeps the selected preparation cadence without inventing a medication schedule", () => {
  for (const input of views(parseSig("Shake well twice daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.schedule).toBeUndefined();
    expect(member.amounts).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Shake thoroughly twice daily.");
  }
});

it("retains a declared manner in both languages when adding the preparation cadence", () => {
  const result = parseSig("Shake well twice daily and take 5 mL once daily", {
    instructionConceptMap: { well: { role: AdviceArgumentRole.Manner,
      code: "clinic-thorough", display: "until uniform", i18n: { th: "จนเข้ากัน" } } }
  });
  for (const input of views(result)) {
    const action = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
    expect(action?.args[0]).toMatchObject({ role: "manner", conceptId: "clinic-thorough" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Shake until uniform twice daily");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เขย่าจนเข้ากันวันละ 2 ครั้ง");
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});
