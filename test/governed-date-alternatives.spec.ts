import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";
import { getMedicationLexerLocalePack, registerMedicationLexerLocalePack } from "../src/lexer/locale";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 8, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const options = { datePolicy: { referenceDate: "2027-01-01" } };
function views(source: string, locale?: string) {
  const p = parseSig(source, { ...options, locale });
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 2 tablets on 2 or 3 January at 08:00", 2],
  ["Take 2 tablets on January 2 or 3, 2027 at 08:00", 2],
  ["Take 2 tablets on 2 or 3 or 4 January at 08:00", 3],
  ["Take 2 tablets on January 2 or January 3 at 08:00", 2],
  ["Take 2 tablets on 2027-01-02 or 2027-01-03 at 08:00", 2],
  ["กิน 2 เม็ด วันที่ 2 หรือ 3 ม.ค. เวลา 08:00", 2],
  ["กิน 2 เม็ด วันที่ 2 หรือวันที่ 3 มกราคม 2570 เวลา 08:00", 2]
] as const)("shares the measured head and clock only across selected dates in %s", (source, count) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(count);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual(Array(count).fill(2));
    const required = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(required);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(required);
    const choices = rows.map(row => row.choice!);
    expect(new Set(choices.map(c => c.groupId)).size).toBe(1);
    expect(new Set(choices.map(c => c.branchId)).size).toBe(count);
    for (const [i, choice] of choices.entries()) {
      const q = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(dosage, q)).toEqual(["2027-01-0" + (i + 2) + "T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...q, dosage })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  }
});

it.each([
  "Take 1 tablet now, take 2 tablets twice daily on 2 or 3 January PRN",
  "กิน 1 เม็ดทันที, กิน 2 เม็ด วันละ 2 ครั้ง วันที่ 2 หรือ 3 มกราคม PRN"
])("keeps the preceding dose independent of either PRN date in %s", source => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2, 2]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    for (const [i, row] of rows.slice(1).entries()) {
      expect(row.asNeeded).toBe(true);
      expect(row.schedule?.recurrence?.frequency).toBe(2);
      const { groupId, branchId } = row.choice!;
      const q = { ...query, alternativeChoices: { [groupId]: branchId },
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(dosage, q).map(t => t.slice(8, 16))).toEqual(["01T00:00", "0" + (i+2) + "T08:00", "0" + (i+2) + "T20:00"]);
      expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(5);
    }
  }
});

it.each([
  ["Take 1 tablet now, repeat 2 tablets ", "on 2 or 3 January", "PRN"],
  ["Take 1 tablet now, repeat 2 tablets twice daily ", "on 2 January or 3 January", "if vomiting"],
  ["Take 1 tablet now, repeat ", "on 2027-01-02 or 2027-01-03", "if vomiting"],
  ["Take 1 tablet now, repeat 2 tablets twice daily ", "on 31 February or 3 March", "PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ", "วันที่ 2 หรือ 3 ม.ค.", "PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ", "วันที่ 2 หรือวันที่ 3 มกราคม", "PRN"]
])("retains the complete dependent Time in %s%s %s", (prefix, date, guard) => {
  for (const dosage of views(prefix + date + " " + guard)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(1);
    const action = graph.actions[0];
    expect(action.predicate.lemma).toBe("repeat");
    expect(action.args.find(a => a.text === date)).toMatchObject({ role: "time", authoredPhrase: true });
    if (guard === "PRN") expect(action.args[action.args.length-1]).toMatchObject({ role: "manner", asNeeded: true });
    else expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(date);
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("resolves only the selected list, preserving its own conjunction", () => {
  for (const dosage of views("Take 2 tablets on 2 or 3 January and 4 January")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.schedule?.explicitEvents)).toEqual([["2027-01-02"], ["2027-01-03", "2027-01-04"]]);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([2, 2]);
    expect(rows.map(row => {
      const { groupId, branchId } = row.choice!;
      return calculateTotalUnits({ dosage, ...query, alternativeChoices: { [groupId]: branchId } }).totalUnits;
    })).toEqual([2, 4]);
  }
});

it("uses the configured month and governor, preserving the shared explicit year", () => {
  const pack = getMedicationLexerLocalePack("en")!;
  try {
    registerMedicationLexerLocalePack({ ...pack, dateLexicon: {
      months: [{ month: 1, forms: ["Alpha"] }], eventLead: "via\\s+", listSeparator: "\\s+plus\\s+"
    } });
    for (const dosage of views("Take 2 tablets via 2 Alpha or 3 Alpha 2028", "en")) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(r => r.schedule?.explicitEvents)).toEqual([["2028-01-02"], ["2028-01-03"]]);
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([2, 2]);
    }
  } finally {
    registerMedicationLexerLocalePack(pack);
  }
});

it("keeps an authored prohibition over the whole date choice", () => {
  for (const dosage of views("Do not take 1 tablet daily on 2 or 3 January")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const action = rows[0].syntax!.instructionGraph!.actions[0];
    expect(action.polarity).toBe("negate");
    expect(action.args).toContainEqual(expect.objectContaining({ role: "time", text: "on 2 or 3 January" }));
    expect(nextDueDoses(dosage, query)).toEqual([]);
  }
});

it.each([
  ["Take 2 tablets on 2 or 3 January if vomiting", "vomiting", 2],
  ["Take 2 tablets on 2 or 3 or 4 January if vomiting more than 3 times a day", "vomiting more than 3 times a day", 3],
  ["Take 2 tablets on 2027-01-02 or 2027-01-03 if eye pain", "eye pain", 2],
  ["กิน 2 เม็ด วันที่ 2 หรือ 3 มกราคม หากอาเจียน", "อาเจียน", 2]
] as const)("selects the same full indication on every date in %s", (source, reason, count) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.syntax?.prn?.reason?.text)).toEqual(Array(count).fill(reason));
    expect(rows.map(r => r.asNeeded)).toEqual(Array(count).fill(true));
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual(Array(count).fill(2));
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const row of rows) {
      const { groupId, branchId } = row.choice!;
      expect(calculateTotalUnits({ ...query, dosage, alternativeChoices: { [groupId]: branchId } }).totalUnits).toBe(2);
    }
  }
});

it.each([
  ["Take 1 tablet now, take 2 tablets twice daily on 2 January 2027 or 3 January 2027 if pulse < 60", "pulse"],
  ["กิน 1 เม็ดทันที, กิน 2 เม็ด วันละ 2 ครั้ง วันที่ 2 หรือ 3 มกราคม หากชีพจรต่ำกว่า 60", "ชีพจร"]
])("evaluates the predicate only on the selected dose in %s", (source, name) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(3);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    for (const [i, row] of rows.slice(1).entries()) {
      expect(row.predicate).toMatchObject({ name, operation: "lt", value: 60 });
      expect(row.asNeeded).toBeFalsy();
      const { groupId, branchId } = row.choice!;
      for (const allowed of [false, true]) {
        const q = { ...query, alternativeChoices: { [groupId]: branchId }, evaluateCondition: () => allowed,
          frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
        const day = "0" + (i + 2);
        expect(nextDueDoses(dosage, q).map(t => t.slice(8, 16))).toEqual(allowed
          ? ["01T00:00", day + "T08:00", day + "T20:00"] : ["01T00:00"]);
        expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(allowed ? 5 : 1);
      }
    }
  }
});

it("retains a following conditional call on its own predicate", () => {
  for (const dosage of views("Take 2 tablets on 2 or 3 January if vomiting, call the clinic")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows.every(r => !r.asNeeded && !r.predicate)).toBe(true);
    const graph = rows[1].syntax!.instructionGraph!;
    expect(graph.actions[0].predicate.lemma).toBe("call");
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
  }
});

it("keeps the reason local to a separately measured choice", () => {
  for (const dosage of views("Take 2 tablets on 2 January or 1 tablet on 3 January if vomiting")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([2, 1]);
    expect(rows.map(r => r.syntax?.prn?.reason?.text)).toEqual([undefined, "vomiting"]);
  }
});

it("preserves the predicate under a registered date governor", () => {
  const pack = getMedicationLexerLocalePack("en")!;
  try {
    registerMedicationLexerLocalePack({ ...pack, dateLexicon: {
      months: [{ month: 1, forms: ["Alpha"] }], eventLead: "via\\s+"
    } });
    for (const dosage of views("Take 2 tablets via 2 or 3 Alpha if vomiting", "en")) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(r => r.schedule?.explicitEvents)).toEqual([["2027-01-02"], ["2027-01-03"]]);
      expect(rows.map(r => r.syntax?.prn?.reason?.text)).toEqual(["vomiting", "vomiting"]);
    }
  } finally {
    registerMedicationLexerLocalePack(pack);
  }
});

it("keeps month-first days and their year out of the dose, on each timed administration", () => {
  const source = "Take 1 tablet on January 1 and 3, 2027 at 08:00; Take 1 tablet on January 2 and 4, 2027 at 10:00";
  for (const dosage of views(source, "en-GB")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 1]);
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-02T10:00:00+00:00",
      "2027-01-03T08:00:00+00:00", "2027-01-04T10:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 4, unit: "tab" });
  }
});

it("uses a registered list separator inside a month and leaves the next measured dose separate", () => {
  const pack = getMedicationLexerLocalePack("en")!;
  try {
    registerMedicationLexerLocalePack({ ...pack, dateLexicon: {
      months: [{ month: 1, forms: ["Alpha"] }], eventLead: "via\\s+", listSeparator: "\\s+plus\\s+"
    } });
    for (const dosage of views("Take 1 tablet via Alpha 1 plus 2 plus 3, 2027 and 2 tablets in the evening", "en")) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(rows[0].schedule?.explicitEvents).toEqual(["2027-01-01", "2027-01-02", "2027-01-03"]);
    }
  } finally {
    registerMedicationLexerLocalePack(pack);
  }
});

it.each([
  ["en", "Take 2 tablets on 2 or 3 January if vomiting, call the clinic.", "vomiting"],
  ["en", "Take 2 tablets on 2 or 3 January. If vomiting, call the clinic.", "vomiting"],
  ["th", "กิน 2 เม็ด วันที่ 2 หรือ 3 มกราคม หากอาเจียน ให้โทรหาคลินิก.", "อาเจียน"],
  ["th", "กิน 2 เม็ด วันที่ 2 หรือ 3 มกราคม. หากอาเจียน ให้โทรหาคลินิก.", "อาเจียน"],
] as const)("preserves the original date choice and a separate guarded call in %s: %s", (locale, source, symptom) => {
  const parsed = parseSig(source, { ...options, locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = structuredClone(parsed.fhirNext);
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, r6,
    toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(r6)]) {
    const dosage = structuredClone(view);
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0]?.quantity?.value, row.schedule?.explicitEvents])).toEqual([
      [2, ["2027-01-02"]], [2, ["2027-01-03"]]
    ]);
    expect(rows.every(row => !row.asNeeded && !row.predicate && !row.conditionTarget)).toBe(true);
    const calls = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(call => call.predicate.lemma === "call")).toBe(true);
    expect(new Set(calls.map(call => call.authoredOccurrenceId)).size).toBe(1);
    for (const row of rows) {
      const graph = row.syntax?.instructionGraph;
      if (graph?.actions.length) expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: symptom })
      }));
    }
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, row] of rows.entries()) for (const allowed of [false, true]) {
      const choice = row.choice!;
      const q = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId }, evaluateCondition: () => allowed };
      expect(nextDueDoses(dosage, q)).toEqual(["2027-01-0" + (i + 2) + "T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(2);
    }
  }
});
