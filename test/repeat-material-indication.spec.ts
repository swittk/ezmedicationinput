import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

it.each([
  [lead + "repeat 2 tablets with milk PRN", "milk", "นม", false],
  [lead + "repeat 2 tablets with water PRN", "water", "น้ำ", false],
  [lead + "repeat 2 tablets with food or milk PRN", "food or milk", "อาหารหรือนม", false],
  [lead + "retake 2 tablets with milk PRN", "milk", "นม", false],
  [lead + "retake 2 tablets with food or milk PRN", "food or milk", "อาหารหรือนม", false],
  [lead + "repeat the dose with milk PRN", "milk", "นม", false],
  [lead + "repeat 2 blood tests with milk PRN", "milk", "milk", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด พร้อมนม PRN", "milk", "นม", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ขนาดยา พร้อมนม PRN", "milk", "นม", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ พร้อมนม PRN", "milk", "นม", true]
] as const)("keeps the material and PRN on the dependent repeat in %s", (source, en, th, procedure) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    expect(args).toHaveLength(3);
    expect(args.find(a => a.role === "substance")).toMatchObject({ relation: "with", text: source.includes("พร้อม") ? "นม" : en });
    expect(args[2]).toMatchObject({ role: "manner", text: "PRN" });
    if (source.includes("2 tablets") || source.includes("2 เม็ด"))
      expect(args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 2, unit: "tab" });
    if (procedure) expect(args[0].text).toBe(source.includes("blood") ? "2 blood tests" : "2 รายการ");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.split(en)).toHaveLength(2);
    expect(label.match(/as needed/giu)).toHaveLength(1);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split(th)).toHaveLength(2);
  }
});

it.each([
  lead + "repeat 2 tablets with Zorbel PRN",
  lead + "repeat 2 tablets every morning with Zorbel PRN",
  lead + "repeat the dose every night with Zorbel PRN",
  lead + "repeat 2 tablets every morning at 08:00 with Zorbel PRN",
  lead + "retake 2 tablets every morning at 08:00 with Zorbel PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า พร้อม Zorbel PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า เวลา 08:00 พร้อม Zorbel PRN"
])("keeps an uncoded companion and its indication on the same repeat in %s", source => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const args = row.syntax!.instructionGraph!.actions[0].args;
    const companions = args.filter(arg => arg.relation === "with");
    expect(companions).toMatchObject([{ role: "object", text: "Zorbel" }]);
    expect(companions[0].coding).toBeUndefined();
    expect(companions[0].conceptId).toBeUndefined();
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    if (source.includes("08:00"))
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: "08:00" }));
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label.match(/zorbel/giu)).toHaveLength(1);
      if (locale === "en") expect(label.match(/as needed/giu)).toHaveLength(1);
    }
  }
});

it.each([
  [lead + "repeat 2 tablets twice with food PRN", "amount", "time", "food", true],
  [lead + "repeat 2 tablets twice after meals PRN", "amount", "time", "meals", true],
  [lead + "repeat 2 tablets twice at 8am PRN", "amount", "time", "8am", true],
  [lead + "repeat 2 tablets twice with food if vomiting", "amount", "time", "food", true],
  [lead + "repeat 2 tablets twice with food or milk PRN", "amount", "substance", "food or milk", true],
  [lead + "repeat 2 tablets twice with water for 3 days PRN", "amount", "substance", "water", true],
  [lead + "repeat 2 tablets twice for 3 days with water PRN", "amount", "substance", "water", true],
  [lead + "repeat 2 tablets twice with morning coffee PRN", "amount", "object", "morning coffee", true],
  [lead + "repeat the dose twice with milk PRN", "object", "substance", "milk", true],
  [lead + "repeat twice for 3 days with food PRN", "", "time", "food", true],
  [lead + "repeat twice with water PRN", "", "substance", "water", true],
  [lead + "repeat 2 blood tests twice with food PRN", "object", "time", "food", false],
  [lead + "retake 2 tablets twice with food PRN", "object", "time", "food", false],
  [lead + "retake 2 tablets twice with food PRN", "amount", "time", "food", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด 2 ครั้ง พร้อมอาหาร PRN", "amount", "time", "อาหาร", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด 2 ครั้ง พร้อมน้ำ PRN", "amount", "substance", "น้ำ", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 ครั้ง พร้อมอาหาร PRN", "", "time", "อาหาร", true]
] as const)("binds the count to the indicated repeat in %s (%s)", (source, nominal, role, text, open) => {
  const options = source.includes("retake") ?
    { instructionActionMap: { retake: { ...retake, acceptsAmount: nominal === "amount" } } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.count).toBeUndefined();
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(1);
    const args = graph.actions[0].args;
    let i = 0;
    if (nominal) expect(args[i++].role).toBe(nominal);
    if (nominal === "amount") expect(args[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    const count = args[i++];
    expect(count).toMatchObject({ role: "time", authoredPhrase: true, quantity: { value: 2 },
      i18n: { en: "twice", th: "2 ครั้ง" } });
    expect(count.quantity?.unit).toBeUndefined();
    const complement = args[i++];
    expect(complement).toMatchObject({ role, text });
    expect(source.slice(complement.span!.start, complement.span!.end)).toBe(text);
    if (source.includes("3 days")) expect(args[i++]).toMatchObject({ role: "duration", quantity: { value: 3, unit: "d" } });
    if (source.endsWith("PRN")) expect(args[i++]).toMatchObject({ role: "manner", text: "PRN", asNeeded: true });
    else expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0, text: "if vomiting" }));
    expect(args).toHaveLength(i);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (open) expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.split("twice")).toHaveLength(2);
    if (text === "water") expect(en.split("with water")).toHaveLength(2);
    if (text === "อาหาร" || text === "น้ำ") {
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("2 ครั้ง");
      expect(th).toContain(text);
    }
  }
});

it("keeps an explicitly dose-defining action independent with its own count", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets twice with food PRN", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(5);
  }
});

it.each([
  [lead + "repeat 2 tablets twice daily for 3 days with food PRN", "amount", "time", "food", true],
  [lead + "repeat 2 tablets twice daily with water for 3 days PRN", "amount", "substance", "water", true],
  [lead + "repeat 2 tablets twice daily for 3 days with water PRN", "amount", "substance", "water", true],
  [lead + "repeat twice daily with water PRN", "", "substance", "water", true],
  [lead + "repeat twice daily with food PRN", "", "time", "food", true],
  [lead + "repeat twice daily after meals PRN", "", "time", "meals", true],
  [lead + "repeat twice daily with food if vomiting", "", "time", "food", true],
  [lead + "repeat 2 blood tests twice daily with water for 3 days PRN", "object", "substance", "water", false],
  [lead + "retake 2 tablets twice daily with water for 3 days PRN", "object", "substance", "water", false],
  [lead + "retake 2 tablets twice daily with water for 3 days PRN", "amount", "substance", "water", true],
  [lead + "repeat the dose twice daily for 3 days with food PRN", "object", "time", "food", true],
  [lead + "repeat 2 tablets twice daily at 08:00 or 20:00 PRN", "amount", "time", "08:00 or 20:00", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง นาน 3 วัน พร้อมอาหาร PRN", "amount", "time", "อาหาร", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ วันละ 2 ครั้ง พร้อมน้ำ PRN", "", "substance", "น้ำ", true]
] as const)("binds the count or cadence to the indicated repeat in %s (%s)", (source, nominal, role, text, open) => {
  const options = source.includes("retake") ?
    { instructionActionMap: { retake: { ...retake, acceptsAmount: nominal === "amount" } } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.count).toBeUndefined();
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(1);
    const args = graph.actions[0].args;
    let i = 0;
    if (nominal) expect(args[i++].role).toBe(nominal);
    if (nominal === "amount") expect(args[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    const time = args[i++];
    expect(time).toMatchObject({ role: "time", coding: { code: "BID" } });
    const complement = args[i++];
    expect(complement).toMatchObject({ role, text });
    expect(source.slice(complement.span!.start, complement.span!.end)).toBe(text);
    if (source.includes("3 days") || source.includes("3 วัน")) expect(args[i++]).toMatchObject({ role: "duration", quantity: { value: 3, unit: "d" } });
    if (source.endsWith("PRN")) expect(args[i++]).toMatchObject({ role: "manner", text: "PRN", asNeeded: true });
    else expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0, text: "if vomiting" }));
    expect(args).toHaveLength(i);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (open) expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.split("twice daily")).toHaveLength(2);
    if (text.includes(" or ")) expect(en).toContain(text);
    if (text === "water") expect(en.split("with water")).toHaveLength(2);
    if (text === "อาหาร" || text === "น้ำ") {
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("2 ครั้ง");
      expect(th).toContain(text);
    }
  }
});

it.each(["repeat", "repeat 2 tablets", "repeat 2 blood tests"])(
  "preserves an explicit alternative after %s with cadence, companion and indication", head => {
    for (const dosage of views(lead + head + " twice daily with food PRN or repeat 1 tablet daily PRN")) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
      expect(rows[0].syntax!.instructionGraph!.actions[0].args.slice(-3).map(a => a.text))
        .toEqual(["twice daily", "food", "PRN"]);
      expect(rows[1].syntax!.instructionGraph!.actions[0].args.map(a => a.text)).toEqual(["1 tablet", "daily", "PRN"]);
      const choice = expect.objectContaining({ code: "alternative-choice-required" });
      expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(choice);
    }
  }
);

it("keeps the full food or milk alternative in a normalized counted repeat", () => {
  for (const dosage of views(lead + "repeat 2 tablets twice with food or milk PRN")) {
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("food or milk");
  }
});
