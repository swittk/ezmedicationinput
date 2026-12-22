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

const provider = { instructionActionMap: { retake } };

it.each([
  lead + "repeat 2 tablets every 6 hours if needed for 3 days then wash hands",
  lead + "repeat 2 tablets every 6 hours for 3 days if needed then wash hands",
  lead + "repeat 2 tablets at bedtime if needed for 3 days then wash hands",
  lead + "repeat the dose every 6 hours if needed for 3 days then wash hands",
  lead + "retake 2 tablets every 6 hours if needed for 3 days then wash hands",
  lead + "retake 2 tablets at bedtime if needed for 3 days then wash hands",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง ถ้าจำเป็น เป็นเวลา 3 วัน แล้วล้างมือ",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง เป็นเวลา 3 วัน ถ้าจำเป็น แล้วล้างมือ"
])("keeps the bound on Repeat before the ordered procedure in %s", source => {
  for (const dosage of views(source, provider)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0], graph = row.syntax?.instructionGraph;
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(graph?.actions).toHaveLength(2);
    const repeat = graph!.actions[0];
    expect(repeat.args.filter(a => a.role === "duration")).toMatchObject([
      { relation: "for", quantity: { value: 3, unit: "d" } }
    ]);
    expect(repeat.args.filter(a => a.role === "time")).toHaveLength(1);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(graph?.relations?.find(r => r.kind === "then" && !r.implicit)).toMatchObject({
      fromActionIndex: 0, toActionIndex: 1
    });
    for (const style of ["long", "short"] as const) {
      const en = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("if needed; then wash");
      expect(en.split("for 3 days")).toHaveLength(2);
    }
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("ถ้าจำเป็น จากนั้นล้างมือ");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["every 6 hours", "every 6 hours if needed for 3 days", "every 6 hours PRN for 3 days"])(
  "does not schedule a medication from a procedure's %s before Then", tail => {
    for (const dosage of views(lead + "repeat 2 blood tests " + tail + " then wash hands")) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "object", text: "2 blood tests" }),
        expect.objectContaining({ role: "time", normalized: "Q6H" })
      ]));
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    }
  });

it("keeps the PRN on the measured follow-up before a procedure", () => {
  for (const dosage of views(lead + "repeat 2 tablets every 6 hours PRN for 3 days then wash hands")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time" }, { role: "manner", text: "PRN" }, { role: "duration" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("preserves the separate provider-authorized dose with its own bounds", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets every 6 hours if needed for 3 days then wash hands", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].schedule?.recurrence?.courseLength?.value).toBe(3);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(25);
  }
});

it("does not dispense an unlicensed indicated Repeat in either language", () => {
  for (const source of [
    "Take 1 tablet now, repeat 2 tablets every 6 hours PRN for 2 to 4 days, then wash hands",
    "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง PRN เป็นเวลา 3 วัน แล้วล้างมือ"
  ]) for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    const actions = course.stages.flatMap(stage => stage.administrations.flatMap(row => row.syntax?.instructionGraph?.actions ?? []));
    const repeat = actions.find(action => action.predicate.semanticClass === "repeat");
    expect(repeat?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "amount", quantity: { value: 2, unit: "tab" } }),
      expect.objectContaining({ role: "time", normalized: "Q6H" }),
      expect.objectContaining({ role: "manner", text: "PRN" }),
      expect.objectContaining({ role: "duration", quantity: source.startsWith("Take") ?
        { range: { low: 2, high: 4 }, unit: "d" } : { value: 3, unit: "d" } })
    ]));
    expect(actions.some(action => action.predicate.lemma === "wash")).toBe(true);
    expect(nextDueDoses(input, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains the authored conjunct, choice and prohibition after a dependent course", () => {
  const beginning = lead + "repeat 2 tablets every 6 hours PRN for 3 days ";
  for (const [text, coordination] of [["and", "conjunction"], ["or", "disjunction"]] as const) {
    for (const input of views(beginning + text + " wash hands")) {
      const course = importCanonicalCourse(input);
      const graph = course.stages.flatMap(stage => stage.administrations).find(row =>
        row.syntax?.instructionGraph?.actions?.some(action => action.predicate.semanticClass === "repeat"))?.syntax?.instructionGraph;
      expect(graph?.actions?.map(action => action.predicate.lemma)).toEqual(["repeat", "wash"]);
      expect(graph?.connectorSpans).toEqual(expect.arrayContaining([
        expect.objectContaining({ text, coordination, actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } })
      ]));
      expect(nextDueDoses(input, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
  for (const input of views(beginning + "then do not drive")) {
    const course = importCanonicalCourse(input);
    const graph = course.stages.flatMap(stage => stage.administrations).find(row =>
      row.syntax?.instructionGraph?.actions?.some(action => action.predicate.semanticClass === "repeat"))?.syntax?.instructionGraph;
    expect(graph?.actions?.[1]).toMatchObject({ predicate: { lemma: "drive" }, polarity: "negate" });
    expect(graph?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1, text: "then" })
    ]));
    expect(nextDueDoses(input, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains the separately measured Then after a dependent as-needed course", () => {
  for (const [need, final, unit, at] of [
    ["PRN", "take 3 tablets at 08:00", "tab", { clocks: ["08:00:00"] }],
    ["as needed", "take 3 capsules at bedtime", "cap", { anchors: ["HS"] }]
  ] as const) for (const input of views(lead + "repeat 2 tablets every 6 hours " + need + " for 3 days then " + final)) {
    const amounts = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(amounts.flatMap(row => row.amounts?.map(amount => amount.quantity?.value) ?? [])).toEqual([1, 3]);
    expect(amounts[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(amounts[0].unresolvedFollowUpDose).toBe(true);
    expect(amounts[0].syntax?.instructionGraph?.actions?.some(action =>
      action.predicate.semanticClass === "repeat" && action.args.some(arg => arg.role === "amount" && arg.quantity?.value === 2))).toBe(true);
    expect(amounts[1].amounts?.[0].quantity?.unit).toBe(unit);
    expect(amounts[1].schedule?.recurrence).toMatchObject(at);
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
