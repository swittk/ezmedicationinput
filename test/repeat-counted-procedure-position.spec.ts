import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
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

const clock = "every morning at 08:00", course = " for 3 weeks PRN";
function mapped(name: string): ParseOptions {
  return { instructionConceptMap: { [name]: { role: AdviceArgumentRole.Object, code: "map", display: "registered item" } } };
}

it.each([
  ["2 blood tests", clock, course], ["2 blood tests", clock, " PRN"],
  ["2 blood tests", "every morning", course], ["2 blood tests", "every morning and evening", course],
  ["2 blood tests", "every night", course], ["2 tablets", clock, course],
  ["2 tablets", "every night", course], ["2 tablets", "every Monday or Friday", course]
] as const)("protects the registered nominal in %s %s%s", (head, name, tail) => {
  const phrase = head + " " + name + tail;
  for (const dosage of views(lead + "repeat " + phrase, mapped(name))) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "object", text: phrase }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (head === "2 blood tests") expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label.toLowerCase().split(phrase.toLowerCase())).toHaveLength(2);
    }
  }
});

it.each([
  [lead + "repeat 2 blood tests every morning at 08:00 for 3 weeks", "08:00", "time"],
  [lead + "repeat 2 blood tests every morning for 3 days", "for 3 days", "duration"],
  [lead + "repeat 2 blood tests every morning with milk", "milk", "substance"],
  [lead + "repeat 2 blood tests every morning for pain despite rest", "for pain despite rest", "manner"],
  [lead + "repeat 2 blood tests every morning for Zorbel", "for Zorbel", "manner"],
  [lead + "repeat 2 blood tests every morning with Zorbel PRN", "Zorbel", "object"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุกเช้า เป็นเวลา 3 วัน", "เป็นเวลา 3 วัน", "duration"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุกเช้า ทุกเย็น PRN", "ทุกเย็น", "time"]
] as const)("keeps the count, time and purpose of a procedure local in %s", (source, text, role) => {
  const thai = source.startsWith("กิน");
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args?.[0].role).toBe("object");
    expect(args?.[0].text).toContain(thai ? "2 รายการ" : "2 blood tests");
    expect(args).toContainEqual(expect.objectContaining({ role, text }));
    if (role === "object") {
      // The opaque companion has no code. The explicit PRN qualifies
      // the procedure, so it must also survive as its own argument.
      expect(args).toMatchObject([{ role: "object", text: "2 blood tests" },
        { role: "time", text: "every morning" }, { role, text, relation: "with" },
        { role: "manner", text: "PRN" }]);
      expect(args![2].coding).toBeUndefined();
      expect(args![2].conceptId).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        expect(label.match(/zorbel/giu)).toHaveLength(1);
        expect(label.match(/as needed|prn|เมื่อจำเป็น/giu)).toHaveLength(1);
      }
    }
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    const label = formatSig(dosage, "long", { locale: thai ? "th" : "en", realizationMode: "normalized" });
    expect(label.toLowerCase()).toContain(text.toLowerCase());
  }
});

it("keeps PRN inside an explicitly registered companion name", () => {
  const name = "Zorbel PRN";
  for (const dosage of views(lead + "repeat 2 blood tests every morning with " + name, mapped(name))) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "2 blood tests" }, { role: "time", text: "every morning" },
      { role: "object", relation: "with", text: name, coding: { code: "map" } }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each([
  ["en", lead + "repeat 2 blood tests every morning at 08:00 with ", "2 blood tests", "", undefined],
  ["en", lead + "repeat 2 blood tests every morning with ", "2 blood tests", " PRN", "indication"],
  ["en", lead + "repeat 2 blood tests every morning with ", "2 blood tests", " if dizzy", "condition"],
  ["th", "กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุกเช้า พร้อม ", "2 รายการ", "", undefined],
  ["th", "กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุกเช้า พร้อม ", "2 รายการ", " PRN", "indication"]
] as const)("retains the registered companion and independent qualifiers in %s: %s / %s / %s",
  (locale, before, object, outside, qualifier) => {
    const name = "Zorbel PRN", source = before + name + outside;
    const result = parseSig(source, { ...mapped(name), locale });
    for (const dosage of [result.meta.canonical.course!, structuredClone(result.fhir),
      structuredClone(result.fhirNext), structuredClone(toFhirR5Dosages(result.fhirNext))]) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.find(row => row.amounts?.some(amount => amount.quantity.value === 1))?.asNeeded).toBeFalsy();
      const graph = rows.map(row => row.syntax?.instructionGraph)
        .find(graph => graph?.actions.some(action => action.args.some(arg => arg.text === object)));
      const action = graph?.actions.find(action => action.args.some(arg => arg.text === object));
      expect(action?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "object", relation: "with", text: name,
          coding: expect.objectContaining({ code: "map" }),
          span: { start: before.length, end: before.length + name.length } }),
        expect.objectContaining({ role: "time" })
      ]));
      const span = { start: before.length + name.length + 1, end: source.length };
      expect(action?.args.filter(arg => arg.role === "manner").map(arg => arg.span))
        .toEqual(qualifier === "indication" ? [span] : []);
      if (qualifier === "condition") expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: "if", span, toActionIndex: graph?.actions.indexOf(action!),
        condition: expect.objectContaining({ coding: expect.objectContaining({ code: "404640003" }) })
      }));
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    }
  });

it("keeps a registered dose-defining head eligible for its own amount and clock", () => {
  const options = { ...mapped(clock), instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets " + clock + course, options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].amounts?.[0]?.quantity?.value).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});

const dosing = { instructionActionMap: { retake: { ...retake, definesDose: true } } };

it.each([
  [lead, "2 blood tests", clock + course, "every morning", "PRN"],
  [lead, "two blood tests", clock + course, "every morning", "PRN"],
  [lead, "2 blood tests", "every morning for pain", "every morning", "for pain"],
  [lead, "2 blood tests", "every night PRN", "every night", "PRN"],
  [lead, "2 blood tests", "every morning and evening with food PRN", "every morning and evening", "PRN"],
  ["กิน 1 เม็ดทันที, ", "2 รายการ", "ทุกเช้า เวลา 08:00 เป็นเวลา 3 วัน PRN", "ทุกเช้า", "PRN"],
  ["กิน 1 เม็ดทันที, ", "2 รายการ", "ทุกเช้า เป็นเวลา 3 วัน PRN", "ทุกเช้า", "PRN"]
])("keeps a provider's counted procedure local in %sretake %s %s", (start, object, tail, time, reason) => {
  for (const dosage of views(start + "retake " + object + " " + tail, dosing)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const first = stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
    const args = first.syntax!.instructionGraph!.actions[0].args;
    expect(args[0]).toMatchObject({ role: "object", text: object });
    expect(args[1]).toMatchObject({ role: "time", text: time });
    expect(args.some(a => a.role === "amount")).toBe(false);
    if (tail.includes("08:00")) expect(args[2]).toMatchObject({ role: "time", text: "08:00" });
    if (tail.includes("3")) expect(args[args.length - 2]).toMatchObject({ role: "duration", quantity: { value: 3 } });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: reason });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("does not extract a clock from a registered nominal following a procedure count", () => {
  const object = "2 blood tests " + clock + course;
  for (const dosage of views(lead + "retake " + object, { ...mapped(clock), ...dosing })) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "object", text: object }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("uses the caller's unit vocabulary to distinguish a count from a dose", () => {
  const source = lead + "retake 2 zunit " + clock + course;
  for (const dosage of views(source, dosing)) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  for (const dosage of views(source, { ...dosing, unitMap: { zunit: "tab" } })) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});
