import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4 };
const immediate = ["2027-01-01T00:00:00+00:00"];

function views(source: string, options?: Parameters<typeof parseSig>[1]) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "If pain take 1 tablet now repeat 1 tablet after 6 hours up to 3 doses", reason: "pain", amount: 1, cap: 3 },
  { source: "If pain take 1 tablet now then repeat 2 tablets in 6 hours up to 3 doses", reason: "pain", amount: 2, cap: 3 },
  { source: "If pain take 1 tablet now then repeat 2 tablets after 6 hours", reason: "pain", amount: 2 },
  { source: "Take 1 tablet now then repeat 2 tablets after 6 hours, up to 3 doses", amount: 2, cap: 3 },
  { source: "Take 1 tablet now, repeat 2 tablets after 6 hours", amount: 2 },
  { source: "ถ้าปวด กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", reason: "ปวด", amount: 2 },
  { source: "กิน 1 เม็ดทันทีเมื่อปวด แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", reason: "ปวด", amount: 2 },
  { source: "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", amount: 2 }
])("keeps the elapsed repeat as a dependent dose in $source", ({ source, reason, amount, cap }) => {
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(m.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { semanticClass: "repeat" }, args: [
        { role: "amount", quantity: { value: amount, unit: "tab" } },
        { role: "duration", quantity: { value: 6, unit: "h" } }
      ] }
    ]);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/repeat/gi)).toHaveLength(1);
    expect(th.match(/ทำซ้ำ/g)).toHaveLength(1);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("keeps a period limit outside a repeat even with an explicit sequence", () => {
  const source = "If pain take 1 tablet now then repeat 2 tablets in 6 hours no more than 3 doses per day";
  for (const input of views(source)) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.occurrenceCap).toMatchObject({ max: 3, period: 1, periodUnit: FhirPeriodUnit.Day });
    expect(m.schedule?.recurrence?.countMax).toBeUndefined();
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
  }
});

it("keeps the second guard on the repeat across a sequence and comma", () => {
  const source = "If pain take 1 tablet now then if fever, repeat 2 tablets after 6 hours";
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const m = course.stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe("pain");
    expect(m.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: "fever" })
    }));
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
  }
});

it("honors the configured Repeat's direct object valence", () => {
  const source = "If pain take 1 tablet now then retake 2 tablets after 6 hours";
  for (const acceptsAmount of [undefined, false]) {
    const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
      realizer: "relation-duration" as const, acceptsAmount };
    for (const input of views(source, { instructionActionMap: { retake } })) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      const repeat = m.syntax?.instructionGraph?.actions[0];
      expect(repeat?.predicate.lemma).toBe("retry");
      expect(repeat?.args[0].role).toBe(acceptsAmount === false ? "object" : "amount");
      expect(nextDueDoses(input, query)).toEqual(immediate);
    }
  }
});

it("keeps a repeated test outside the medication calculation", () => {
  const source = "Take 1 tablet now, repeat blood test after 6 hours up to 3 doses";
  for (const input of views(source)) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(m.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", text: "blood test" });
    expect(m.unresolvedFollowUpDose).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});
