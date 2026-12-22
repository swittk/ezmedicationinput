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
  { source: "If pain take 1 tablet now if pain persists repeat 1 tablet after 6 hours",
    reason: "pain", condition: "pain persists", amount: 1 },
  { source: "If pain take 1 tablet now if pain persists, repeat 2 tablets after 6 hours",
    reason: "pain", condition: "pain persists", amount: 2 },
  { source: "If pain take 1 tablet now if fever repeat after 6 hours",
    reason: "pain", condition: "fever" },
  { source: "If pain take 1 tablet now if pain persists repeat 1 tablet after 6 hours up to 3 doses",
    reason: "pain", condition: "pain persists", amount: 1, cap: 3 },
  { source: "If pain take 1 tablet now if pain persists repeat after 6 hours up to 3 doses",
    reason: "pain", condition: "pain persists", cap: 3 },
  { source: "Take 1 tablet now if pain persists, repeat 2 tablets after 6 hours",
    condition: "pain persists", amount: 2 },
  { source: "ถ้าปวด กิน 1 เม็ดทันที ถ้ายังปวดให้กินซ้ำ 1 เม็ดหลัง 6 ชั่วโมง",
    reason: "ปวด", condition: "ยังปวด", amount: 1 },
  { source: "ถ้าปวด กิน 1 เม็ดทันที ถ้ายังปวดให้กินซ้ำหลัง 6 ชั่วโมง",
    reason: "ปวด", condition: "ยังปวด" },
  { source: "กิน 1 เม็ดทันทีเมื่อปวด, ถ้ายังปวดให้กินซ้ำ 1 เม็ดหลัง 6 ชั่วโมง",
    reason: "ปวด", condition: "ยังปวด", amount: 1 }
])("attaches the second predicate to the dependent repeat in $source", ({ source, reason, condition, amount, cap }) => {
  for (const v of views(source)) {
    const before = JSON.stringify(v);
    const c = importCanonicalCourse(v);
    expect(c.stages).toHaveLength(1);
    expect(c.stages[0].administrations).toHaveLength(1);
    const m = c.stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    expect(Boolean(m.asNeeded)).toBe(Boolean(reason));
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    const graph = m.syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    const a = graph!.actions[0];
    expect(a.predicate.semanticClass).toBe("repeat");
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: condition })
    }));
    const dose = a.args.find(arg => arg.role === "amount");
    if (amount) expect(dose?.quantity).toMatchObject({ value: amount, unit: "tab" });
    else expect(dose).toBeUndefined();
    expect(a.args.find(arg => arg.role === "duration")?.quantity).toMatchObject({ value: 6, unit: "h" });
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(v, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ ...query, dosage: v, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    if (condition !== "fever") {
      expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("If pain persists, repeat");
      expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("ถ้ายังปวดให้ทำซ้ำ");
    }
    expect(JSON.stringify(v)).toBe(before);
  }
});

it.each(["repeat blood test after 6 hours", "do not repeat after 6 hours"])(
  "keeps a procedure or prohibition outside the medication count in %s", tail => {
    for (const v of views("If pain take 1 tablet now if pain persists " + tail)) {
      const m = importCanonicalCourse(v).stages[0].administrations[0];
      expect(m.syntax?.prn?.reason?.text).toBe("pain");
      expect(m.unresolvedFollowUpDose).toBeUndefined();
      expect(nextDueDoses(v, query)).toEqual(immediate);
      expect(calculateTotalUnits({ ...query, dosage: v, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
    }
  });

it("respects provider amount selection and leaves the unknown condition uncoded", () => {
  const source = "If pain take 1 tablet now if Zorbix flares retake 2 tablets after 6 hours";
  for (const acceptsAmount of [undefined, false]) {
    const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
      realizer: "relation-duration" as const, acceptsAmount };
    for (const v of views(source, { instructionActionMap: { retake } })) {
      const m = importCanonicalCourse(v).stages[0].administrations[0];
      expect(m.syntax?.prn?.reason?.text).toBe("pain");
      const graph = m.syntax?.instructionGraph;
      const guard = graph?.relations?.find(r => r.kind === "if");
      expect(guard?.condition?.text).toBe("Zorbix flares");
      const predicate = guard?.condition;
      expect(predicate && "coding" in predicate ? predicate.coding : undefined).toBeUndefined();
      const a = graph!.actions[0];
      expect(a.predicate.lemma).toBe("retry");
      expect(a.args[0].role).toBe(acceptsAmount === false ? "object" : "amount");
      expect(nextDueDoses(v, query)).toEqual(immediate);
    }
  }
});

it.each(["in 6 hours", "after 6 hours", "every 6 hours"])(
  "bounds the medication separately from the guarded repeat %s", interval => {
    const source = "If pain take 1 tablet now if fever repeat 2 tablets " + interval + " no more than 3 doses per day";
    for (const v of views(source)) {
      const m = importCanonicalCourse(v).stages[0].administrations[0];
      expect(m.schedule?.recurrence?.occurrenceCap).toMatchObject({ max: 3, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(m.schedule?.recurrence?.countMax).toBeUndefined();
      expect(m.syntax?.prn?.reason?.text).toBe("pain");
      const graph = m.syntax?.instructionGraph;
      expect(graph?.relations?.find(r => r.kind === "if")?.condition?.text).toBe("fever");
      expect(graph?.actions[0].args).toHaveLength(2);
      expect(graph?.actions[0].args[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(m.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(v, query)).toEqual(immediate);
      expect(() => calculateTotalUnits({ ...query, dosage: v, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it("keeps a dose ceiling outside a repeated procedure object", () => {
  const source = "If pain take 1 tablet now if fever repeat blood test after 6 hours up to 3 doses";
  for (const v of views(source)) {
    const m = importCanonicalCourse(v).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(m.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", text: "blood test" });
    expect(m.unresolvedFollowUpDose).toBeUndefined();
    expect(nextDueDoses(v, query)).toEqual(immediate);
    expect(calculateTotalUnits({ ...query, dosage: v, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
  }
});

it.each([
  { source: "1 tablet now repeat 2 tablets in 6 hours if needed", amount: 2 },
  { source: "1 tablet now repeat 1 tablet after 6 hours if pain persists", amount: 1 }
])("binds a postposed guard to the Repeat of a headless dose in $source", ({ source, amount }) => {
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const dose = members[0];
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { semanticClass: "repeat" }, args: [
        { role: "amount", quantity: { value: amount, unit: "tab" } },
        { role: "duration", quantity: { value: 6, unit: "h" } }
      ] }
    ]);
    expect(dose.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0
    }));
    expect(dose.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("keeps the original Thai pain instruction and the separate signed elapsed warning", () => {
  const source = "ถ้าปวดกิน 1 เม็ดทันที ถ้ายังปวดห้ามกินซ้ำหลัง 6 ชั่วโมง";
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const measured = rows.find(row => row.amounts?.length);
    expect(measured?.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(measured?.syntax?.prn?.reason?.text).toBe("ปวด");
    expect(measured?.unresolvedFollowUpDose).toBeUndefined();
    const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
    const graph = graphs.find(g => g.actions.some(a => a.predicate.semanticClass === "repeat"));
    const repeat = graph?.actions.findIndex(a => a.predicate.semanticClass === "repeat");
    expect(repeat).toBeGreaterThanOrEqual(0);
    const warning = graph?.actions[repeat!];
    expect(warning?.polarity).toBe("negate");
    expect(warning?.args).toContainEqual(expect.objectContaining({
      role: "duration", relation: "after", quantity: { value: 6, unit: "h" }
    }));
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: repeat, condition: expect.objectContaining({ text: "ยังปวด" })
    }));
    expect(nextDueDoses(dosage, query)).toEqual(immediate);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
  }
});
