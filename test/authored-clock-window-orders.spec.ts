import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension,
  calculateTotalUnits, compareDosages, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse, toFhirR5Dosages, type CanonicalInstructionGraph, type FhirDosage
} from "../src";

function authored(tail: string) {
  const result = parseSig("Rinse 10 mL for 30 seconds twice daily " + tail);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)), structuredClone(result.fhirNext)];
}

it("distinguishes the order of authored windows from a change to a nested limit", () => {
  const early = authored("before 08:00 or after 20:00 and before 22:00");
  const late = authored("after 20:00 and before 22:00 or before 08:00");
  const longer = authored("after 20:00 and before 23:00 or before 08:00");
  for (let i = 0; i < early.length; i++) {
    const before = JSON.stringify([early[i], late[i], longer[i]]);
    expect(compareDosages(early[i], late[i]).status).toBe("equivalent");
    expect(compareDosages(early[i], late[i], { mode: "structural" }).status).toBe("different");
    expect(compareDosages(late[i], longer[i]).status).toBe("different");
    expect(JSON.stringify([early[i], late[i], longer[i]])).toBe(before);
  }
});

it("retains the provider's translation, nested field identity and unknown window metadata", () => {
  const tail = "before 08:00 or after 20:00 and before 22:00";
  const text = "Rinse 10 mL twice daily " + tail;
  const th = "ก่อนแปดโมงเช้าหรือหลังสองทุ่มแต่ก่อนสี่ทุ่ม";
  const evening = {
    relation: AdviceRelation.After as const, time: "20:00:00", windowId: "late",
    windowExtensions: [{ url: "urn:clinic:note", valueString: "retain" }],
    and: [{ relation: AdviceRelation.Before as const, time: "22:00:00",
      source: { url: "beforeClockOption", id: "stop", valueTime: "22:00:00" } }]
  };
  const graph: CanonicalInstructionGraph = {
    sourceText: text, sourceLocale: "en", primaryOwnership: {
      administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 }
    }, actions: [{
      sourceText: text, span: { start: 0, end: text.length }, force: AdviceForce.Instruction,
      predicate: { lemma: "rinse", semanticClass: "cleanse" },
      args: [
        { role: AdviceArgumentRole.Amount, text: "10 mL", quantity: { value: 10, unit: "mL" } },
        { role: AdviceArgumentRole.Time, text: tail, authoredPhrase: true, i18n: { th },
          clockAlternatives: [{ relation: AdviceRelation.Before, time: "08:00:00" }, evening] }
      ]
    }]
  };
  const row: FhirDosage = {
    text, extension: [buildInstructionGraphExtension(graph)!],
    timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }]
  };
  const saved = JSON.stringify(row), native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
  const start = "2027-01-01T00:00:00Z";
  const options = { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
    frequencyDefaults: { byFrequency: { "freq:2/d": ["07:00", "22:00"] } } };
  const review = expect.objectContaining({ code: "timing-required" });
  for (const input of [native, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
    const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
    const time = member.syntax!.instructionGraph!.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Time)!;
    expect(time.clockAlternatives![1]).toMatchObject(evening);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    expect(() => nextDueDoses(input, options)).toThrowError(review);
    expect(() => nextDueDosesDetailed(input, options)).toThrowError(review);
    expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(review);
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(row)).toBe(saved);
});
