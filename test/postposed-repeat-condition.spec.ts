import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const first = ["2027-01-01T00:00:00+00:00"];
const provider = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { tail: "may repeat if needed every 6 hours" },
  { tail: "repeat if needed every 6 hours" },
  { tail: "repeat 1 tablet if needed every 6 hours", amount: 1 },
  { tail: "repeat 1 tablet every 6 hours if needed", amount: 1 },
  { tail: "may repeat 2 tablets if pain persists every 6 hours", amount: 2, pain: true },
  { tail: "repeat 1 tablet if needed every 6 hours up to 3 doses", amount: 1, cap: 3 },
  { tail: "may retake 2 tablets if needed every 6 hours", amount: 2, custom: true },
  { tail: "อาจกินซ้ำถ้าจำเป็นทุก 6 ชั่วโมง", thai: true },
  { tail: "กินซ้ำ 1 เม็ด ถ้าปวด ทุก 6 ชั่วโมง", thai: true, amount: 1, pain: true }
])("keeps the predicate and cadence on $tail", ({ tail, amount, pain, cap, custom, thai }) => {
  const source = (thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + tail;
  for (const view of views(source, custom ? { instructionActionMap: { retake: provider } } : undefined)) {
    const before = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], graph = m.syntax?.instructionGraph;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(m.asNeeded).not.toBe(true);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions).toHaveLength(1);
    const action = graph!.actions[0];
    expect(action.predicate.semanticClass).toBe("repeat");
    if (amount) expect(action.args[0]).toMatchObject({ role: "amount", quantity: { value: amount, unit: "tab" } });
    expect(action.args.find(a => a.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
    const condition = graph?.relations?.find(r => r.kind === "if");
    expect(condition).toMatchObject({ toActionIndex: 0, condition: pain
      ? { coding: { code: "22253000" }, ...(!thai ? { aspect: "persists" } : {}) } : { conceptId: "needed" } });
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/every 6 hours/gi)).toHaveLength(1);
    expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
    expect(en).toContain(pain ? thai ? "if painful" : "if pain persists" : "if needed");
    expect(th).toContain(pain ? thai ? "ถ้าปวด" : "ถ้ายังปวด" : "ถ้าจำเป็น");
    if (!custom) expect(hasUntranslatedText(view, "th")).toBe(false);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it("keeps a bounded recurrence on the repeat and off the first tablet", () => {
  for (const view of views("Take 1 tablet now, repeat 1 tablet if needed twice daily for 3 days")) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    const frame = m.syntax?.instructionGraph?.actions[0];
    expect(frame?.args.map(a => a.role)).toEqual(["amount", "time", "duration"]);
    expect(frame?.args[2].quantity).toMatchObject({ value: 3, unit: "d" });
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  "Take 1 tablet now, do not apply the gel if needed every 6 hours",
  "Take 1 tablet now, do not apply the gel if needed every 6 hours up to 3 doses",
  "กิน 1 เม็ดทันที, ห้ามทาเจลถ้าจำเป็นทุก 6 ชั่วโมง"
])("keeps the conditional prohibition outside the executable schedule in %s", source => {
  for (const view of views(source)) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    const graph = m.syntax?.instructionGraph;
    expect(graph?.actions[0].polarity).toBe("negate");
    expect(graph?.actions[0].args.find(a => a.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(m.schedule?.recurrence?.countMax).toBeUndefined();
    expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("ถ้าจำเป็น");
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(1);
  }
});

it("keeps a lab procedure outside the medication quantity", () => {
  for (const view of views("Take 1 tablet now, repeat blood test if needed every 6 hours")) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", text: "blood test" });
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(1);
  }
});

it("keeps an unknown predicate visible for translation", () => {
  for (const view of views("Take 1 tablet now, may repeat if Zorbix every 6 hours")) {
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("Zorbix");
    expect(hasUntranslatedText(view, "th")).toBe(true);
    expect(nextDueDoses(view, query)).toEqual(first);
  }
});
