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
  { tail: "1 tablet now, repeat 2 tablets as needed every 6 hours", full: true, measured: true },
  { tail: "1 tablet now, repeat 2 tablets as needed every 6 hours up to 3 doses", full: true, measured: true, cap: 3 },
  { tail: "1 tablet now, repeat the dose as needed every 6 hours", full: true },
  { tail: "1 tablet now, may repeat 2 tablets as needed every 6 hours for pain", full: true, measured: true, pain: true },
  { tail: "1 เม็ดทันที, กินซ้ำ 2 เม็ด PRN ทุก 6 ชั่วโมง", full: true, measured: true },
  { tail: "1 เม็ดทันที, กินซ้ำ PRN ทุก 6 ชั่วโมง", full: true },
  { tail: "may repeat as needed every 6 hours" },
  { tail: "repeat 2 tablets as needed every 6 hours", measured: true },
  { tail: "may repeat 2 tablets as needed every 6 hours for pain", measured: true, pain: true },
  { tail: "may repeat the dose as needed every 6 hours for pain", pain: true },
  { tail: "repeat as needed for pain every 6 hours", pain: true },
  { tail: "repeat 2 tablets as needed every 6 hours up to 3 doses", measured: true, cap: 3 },
  { tail: "may repeat as needed every 6 hours with food", meal: true },
  { tail: "repeat 2 tablets as needed every 6 hours with food", measured: true, meal: true },
  { tail: "may retake 2 tablets as needed every 6 hours", measured: true, custom: true },
  { tail: "อาจกินซ้ำ 2 เม็ด PRN ทุก 6 ชั่วโมง", measured: true, thai: true }
])("keeps the indication and interval together on $tail", ({ tail, full, measured, pain, cap, meal, custom, thai }) => {
  const source = full ? tail : (thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + tail;
  for (const view of views(source, custom ? { instructionActionMap: { retake: provider } } : undefined)) {
    const before = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.asNeeded).not.toBe(true);
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(m.unresolvedFollowUpDose).toBe(true);
    const frame = m.syntax?.instructionGraph?.actions[0];
    expect(frame?.predicate.semanticClass).toBe("repeat");
    const args = frame!.args;
    if (measured) expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    const index = args.findIndex(arg => arg.role === "manner");
    expect(index).toBeGreaterThanOrEqual(0);
    expect(args[index + 1]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/every 6 hours/gi)).toHaveLength(1);
    expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
    expect(en).toContain(pain ? "as needed for pain" : "as needed");
    expect(th).toContain(pain ? "เมื่อปวด" : "เมื่อจำเป็น");
    if (meal) {
      expect(en).toContain("with food");
      expect(th).toContain("พร้อมอาหาร");
    }
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it("requires a choice before taking the independently measured alternative", () => {
  for (const view of views("May repeat as needed every 6 hours or take 1 capsule daily")) {
    const course = importCanonicalCourse(view);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].amounts ?? []).toEqual([]);
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "cap" });
    const error = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(view, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ dosage: view, ...query })).toThrowError(error);
  }
});

it("keeps two alternative intervals on their own repeats without scheduling an anonymous dose", () => {
  for (const view of views("Repeat 2 tablets as needed every 6 hours or repeat every 4 hours")) {
    const text = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("2 tablets as needed every 6 hours or repeat every 4 hours");
    expect(nextDueDoses(view, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it.each([
  { tail: "repeat blood test as needed every 6 hours" },
  { tail: "may retake 2 tablets as needed every 6 hours", custom: true }
])("does not promote the procedural object in $tail", ({ tail, custom }) => {
  const options = custom ? { instructionActionMap: { retake: { ...provider, acceptsAmount: false, definesDose: false } } } : undefined;
  for (const view of views("Take 1 tablet now, " + tail, options)) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0].args[0].role).toBe("object");
    expect(m.unresolvedFollowUpDose).not.toBe(true);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it("keeps a configured independent administration and its indication separate", () => {
  for (const view of views("Take 1 tablet now, retake 2 tablets as needed every 6 hours",
    { instructionActionMap: { retake: provider } })) {
    const members = importCanonicalCourse(view).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[1].asNeeded).toBe(true);
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 17, unit: "tab", quantityKind: "maximum" });
  }
});

it.each([
  { tail: "may repeat as needed every 6 hours" },
  { tail: "may repeat the dose as needed every 6 hours for pain" },
  { tail: "repeat 2 tablets as needed twice daily" },
  { tail: "repeat 2 tablets as needed q6h" },
  { tail: "may repeat as needed every 6 hours for Koryl", retained: "Koryl" },
  { tail: "may repeat Zorbix 2 tablets as needed every 6 hours", retained: "Zorbix" }
])("checks the complete translated interval without masking other wording in $tail", ({ tail, retained }) => {
  for (const view of views("Take 1 tablet now, " + tail)) {
    const before = JSON.stringify(view);
    const text = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    if (retained) expect(text.toLowerCase()).toContain(retained.toLowerCase());
    else expect(text).not.toMatch(/[a-z]/i);
    expect(hasUntranslatedText(view, "th")).toBe(Boolean(retained));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it.each([
  { source: "1 tablet now, repeat 2 tablets as needed every 6 hours or call the clinic" },
  { source: "1 tablet now then repeat 2 tablets as needed every 6 hours or call the clinic" },
  { source: "1 tablet now, retake 2 tablets as needed every 6 hours or call the clinic", custom: true },
  { source: "1 tablet now then repeat blood test as needed every 6 hours or call the clinic", procedure: true },
  { source: "1 tablet now, retake 2 tablets PRN every 6 hours or call the clinic", custom: true, procedure: true }
])("keeps both local alternatives after the immediate dose in $source", ({ source, custom, procedure }) => {
  const options = custom ? { instructionActionMap: { retake: { ...provider, acceptsAmount: !procedure, definesDose: false } } } : undefined;
  for (const view of views(source, options)) {
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], actions = m.syntax?.instructionGraph?.actions;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.asNeeded).not.toBe(true);
    expect(actions).toHaveLength(2);
    expect(actions![0].args.map(arg => arg.role)).toEqual([procedure ? "object" : "amount", "manner", "time"]);
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("as needed every 6 hours or call the clinic");
    expect(nextDueDoses(view, query)).toEqual(first);
    const total = () => calculateTotalUnits({ dosage: view, ...query });
    if (procedure) {
      expect(m.unresolvedFollowUpDose).not.toBe(true);
      expect(total()).toMatchObject({ totalUnits: 1, unit: "tab" });
    } else {
      expect(m.unresolvedFollowUpDose).toBe(true);
      expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});
