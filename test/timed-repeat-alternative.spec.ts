import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true };
const provider = { instructionActionMap: { retake: { ...retake, definesDose: false } } };
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(initial);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["repeat 2 blood tests every 6 hours or take 3 tablets at bedtime", "HS"],
  ["repeat blood test daily or take 3 tablets now", "IMD"],
  ["repeat 2 blood tests every 6 hours or take 3 tablets before meals", "AC"],
  ["repeat 2 blood tests after 4 hours every 6 hours or take 3 tablets at bedtime", "HS"],
  ["กินซ้ำ 2 รายการ ทุก 6 ชั่วโมง หรือ กิน 3 เม็ดก่อนนอน", "HS"]
])("closes the selected procedure before the medication's event in %s", (source, anchor) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([undefined, 3]);
    expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({ role: "time" }));
    expect(rows[1].schedule?.recurrence?.anchors).toEqual([anchor]);
    const choice = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(choice);
  }
});

it.each([
  "repeat 2 blood tests every 6 hours if needed",
  "repeat every 6 hours if needed"
])("keeps the guarded leading branch in %s", left => {
  for (const dosage of views(left + " or take 3 tablets at bedtime")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
    expect(rows[1].asNeeded).toBeFalsy();
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("every 6 hours if needed or Take 3 tablets orally at bedtime");
    const choice = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(choice);
  }
});

it("does not share the medication's course with a provider's procedure", () => {
  for (const dosage of views("retake 2 tablets every 6 hours or take 3 tablets daily for 3 days", provider)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2 } }, { role: "time", text: "every 6 hours" }
    ]);
    expect(rows[1].schedule?.recurrence?.courseLength?.value).toBe(3);
  }
});

it("keeps the trailing indication on the selected administration", () => {
  for (const dosage of views("repeat 2 blood tests every 6 hours or take 3 tablets if needed")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[1].asNeeded).toBe(true);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Choose one: Repeat 2 blood tests every 6 hours or Take 3 tablets orally as needed.");
  }
});

it("shares bedtime across compatible measured doses", () => {
  for (const dosage of views("take 2 tablets or take 3 tablets at bedtime")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([2, 3]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["HS"], ["HS"]]);
  }
});

it.each([
  ["repeat 2 tablets", "twice daily", "", "amount"],
  ["repeat 2 tablets", "twice daily", "week 2 onwards", "amount"],
  ["repeat 2 tablets", "twice daily", "from day 2", "amount"],
  ["repeat 2 tablets", "twice daily", "on 2 January", "amount"],
  ["repeat 2 tablets", "daily", "from 2 January 2027", "amount"],
  ["repeat 2 tablets", "every 8 hours", "week 2 onwards", "amount"],
  ["repeat 2 tablets", "twice daily", "for 3 days", "amount"],
  ["repeat 2 blood tests", "twice daily", "for 3 days", "object"],
  ["repeat the dose", "twice daily", "for 3 days", "object"],
  ["retake 2 tablets", "twice daily", "for 3 days", "object"],
  ["retake 2 tablets", "twice daily", "for 3 days", "amount"],
  ["retake 2 tablets", "twice daily", "on 2 January", "object"],
  ["กินซ้ำ 2 เม็ด", "วันละ 2 ครั้ง", "สัปดาห์ที่ 2 เป็นต้นไป", "amount"],
  ["กินซ้ำ 2 เม็ด", "วันละ 2 ครั้ง", "วันที่ 2 มกราคม", "amount"]
] as const)("keeps the first indication in the choice headed by %s %s %s (%s)", (head, time, window, role) => {
  const th = head.startsWith("กิน");
  const source = (th ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + head + " " + time +
    (window ? " " + window : "") + (th ? " PRN หรือกินซ้ำ 1 เม็ดทุกวัน PRN" : " PRN or repeat 1 tablet daily PRN");
  const options = head.startsWith("retake") ?
    { instructionActionMap: { retake: { ...retake, definesDose: false, acceptsAmount: role === "amount" } } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [first, other] = stages[0].administrations;
    expect(first.amounts?.[0].quantity?.value).toBe(1);
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.schedule?.recurrence?.frequency).toBeUndefined();
    expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(first.onsetDays ?? 0).toBe(0);
    const args = first.syntax!.instructionGraph!.actions[0].args;
    expect(args[0].role).toBe(role);
    expect(args[1]).toMatchObject({ role: "time", text: time });
    if (window) expect(args[2]).toMatchObject({ role: window === "for 3 days" ? "duration" : "time", text: window });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN", asNeeded: true });
    expect(other.syntax!.instructionGraph!.actions[0].args.map(arg => arg.text))
      .toEqual(th ? ["1 เม็ด", "ทุกวัน", "PRN"] : ["1 tablet", "daily", "PRN"]);
    const choice = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(choice);
  }
});
