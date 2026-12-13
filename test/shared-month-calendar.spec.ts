import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, findMedicationDateListSpans, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { parseMedicationDateListAt } from "../src/date-interpretation";
import { getMedicationLexerLocalePack, registerMedicationLexerLocalePack } from "../src/lexer/locale";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const options = { datePolicy: { referenceDate: "2027-01-01" } };
function views(input: string) {
  const result = parseSig(input, options);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

it.each([
  ["Take 2 tablets on 2 and 3 January at 08:00", 2],
  ["Take 2 tablets on 2, 3 and 4 Jan 2027 at 08:00", 3],
  ["กิน 2 เม็ด วันที่ 2 และ 3 ม.ค. เวลา 08:00", 2],
  ["กิน 2 เม็ด วันที่ 2, 3 และ 4 มกราคม 2570 เวลา 08:00", 3]
] as const)("keeps day numbers out of medication amounts in %s", (source, count) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    expect(stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(nextDueDoses(dosage, query).map(at => new Date(at).toISOString()))
      .toEqual(["02", "03", "04"].slice(0, count).map(day => "2027-01-" + day + "T08:00:00.000Z"));
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 2 * count, unit: "tab" });
  }
});

it("shares each following month within its own list and stops at another quantity", () => {
  const dates = "on 2, 3 January 2027 and 4, 5 February 2027";
  const source = dates + ", 6 tablets";
  const match = parseMedicationDateListAt(source, 0, options);
  expect(findMedicationDateListSpans(source, options)).toEqual([match]);
  expect(match?.sourceText).toBe(dates);
  expect(match?.events.map(e => e.isoDate)).toEqual(["2027-01-02", "2027-01-03", "2027-02-04", "2027-02-05"]);
});

it("admits the first coordinated day only with the configured lead, separator and month", () => {
  const locale = getMedicationLexerLocalePack("en")!;
  try {
    registerMedicationLexerLocalePack({ ...locale, dateLexicon: {
      months: [{ month: 1, forms: ["Alpha"] }], eventLead: "via\\s+", listSeparator: "\\s+plus\\s+"
    } });
    const settings = { ...options, locale: "en" };
    expect(parseMedicationDateListAt("via 2 plus 3 Alpha", 0, settings)?.events.map(e => e.isoDate))
      .toEqual(["2027-01-02", "2027-01-03"]);
    for (const text of ["2 plus 3 Alpha", "via 2 or 3 Alpha", "via 2 plus 3 tablets", "via 2 plus 3 January"])
      expect(parseMedicationDateListAt(text, 0, settings)).toBeUndefined();
  } finally {
    registerMedicationLexerLocalePack(locale);
  }
});

it("leaves two independent amounts and their dates under disjunction", () => {
  for (const dosage of views("Take 2 tablets on 2 and 3 January 2027 or 1 tablet on 4 January")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([2, 1]);
    expect(rows.map(r => r.schedule?.explicitEvents?.length)).toEqual([2, 1]);
    const choice = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(choice);
  }
});

const lead = "Take 1 tablet now, ", thai = "กิน 1 เม็ดทันที, ";

it.each([
  [lead + "repeat 2 tablets ", "on 2 and 3 January", "PRN"],
  [lead + "repeat 2 tablets twice daily ", "on 31 February 2027", "PRN"],
  [lead + "repeat twice daily ", "on 31 and 3 February 2027", "PRN"],
  [lead + "repeat 2 tablets twice daily ", "on 31 and 3 February 2027", "if vomiting"],
  [lead + "repeat 2 tablets twice daily ", "from 2 and 3 January", "PRN"],
  [thai + "กินซ้ำ 2 เม็ด ", "วันที่ 2 และ 3 ม.ค.", "PRN"],
  [thai + "กินซ้ำ 2 เม็ด ", "วันที่ 2 ม.ค.", "หากอาเจียน"],
  [thai + "กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ", "วันที่ 2 ม.ค.", "หากอาเจียน"],
  [thai + "กินซ้ำ ", "วันที่ 31 ก.พ.", "หากอาเจียน"],
  [thai + "กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ", "วันที่ 31 และ 3 ก.พ.", "PRN"],
  [thai + "กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ", "วันที่ 31 กุมภาพันธ์ 2570", "หากอาเจียน"]
])("retains a non-executable dated indication in %s%s %s", (prefix, date, guard) => {
  const source = prefix + date + " " + guard;
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    expect(row.schedule?.explicitEvents?.length ?? 0).toBe(0);
    const args = graph.actions[0].args;
    if (prefix.includes("2 tablets") || prefix.includes("2 เม็ด"))
      expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    const time = args.find(a => a.text === date);
    expect(time).toMatchObject({ role: "time", authoredPhrase: true });
    if (date.includes("31") || date.startsWith("from")) {
      expect(time?.normalized).toBeUndefined();
      expect(time?.coding).toBeUndefined();
    }
    if (guard === "PRN") expect(args[args.length - 1]).toMatchObject({ role: "manner", asNeeded: true });
    else {
      expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("if vomiting");
    }
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("leaves the condition on the following explicit dose after the abbreviated month", () => {
  for (const dosage of views(thai + "กินซ้ำ 2 เม็ด วันที่ 2 ม.ค. หากอาเจียน กิน 3 เม็ด")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 3]);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[0].syntax!.instructionGraph!.relations?.some(r => r.kind === "if")).toBeFalsy();
  }
});

it.each([
  [lead, "take 2 tablets twice daily ", "on 31 and 3 February 2027", "PRN"],
  [lead, "take 2 tablets twice daily ", "on 31 and 3 February 2027", "if vomiting"],
  [lead, "take 2 tablets ", "on 31 February 2027", "if vomiting"],
  [lead, "take 2 tablets twice daily ", "until 2 and 3 January", "PRN"],
  [lead, "take 2 tablets twice daily ", "from 2 and 3 January", "if vomiting"],
  ["", "Take 2 tablets twice daily ", "on 31 February 2027", "PRN"],
  ["", "Take 2 tablets at 08:00 ", "on 31 and 3 February 2027", "PRN"],
  [thai, "กิน 2 เม็ดวันละ 2 ครั้ง ", "วันที่ 31 และ 3 กุมภาพันธ์ 2570", "PRN"],
  [thai, "กิน 2 เม็ดวันละ 2 ครั้ง ", "วันที่ 31 ก.พ.", "หากอาเจียน"]
])("keeps only the affected dose provisional in %s%s%s %s", (prefix, head, date, guard) => {
  const source = prefix + head + date + " " + guard;
  const parsed = parseSig(source, options);
  const clauses = parsed.meta.canonical.clauses;
  const clause = clauses[clauses.length - 1];
  if (head.includes("twice") || head.includes("วันละ")) expect(clause.provisionalSchedule?.frequency).toBe(2);
  if (head.includes("08:00")) expect(clause.provisionalSchedule?.timeOfDay).toEqual(["08:00:00"]);
  expect(clause.schedule).toBeUndefined();
  for (const dosage of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(prefix ? 2 : 1);
    if (prefix) {
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(rows[0].asNeeded).toBeFalsy();
    }
    const target = rows[rows.length - 1];
    expect(target.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(target.asNeeded).toBe(true);
    expect(target.schedule).toBeUndefined();
    const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(text.toLowerCase()).toContain(date.toLowerCase());
    if (guard !== "PRN") expect(text).toContain("vomiting");
    expect(nextDueDoses(dosage, query)).toEqual(prefix ? ["2027-01-01T00:00:00+00:00"] : []);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains all dated PRN opportunities once both days are real", () => {
  for (const dosage of views(lead + "take 2 tablets twice daily on 2 and 3 January PRN")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(nextDueDoses(dosage, query).map(due => due.slice(8, 16)))
      .toEqual(["01T00:00", "02T08:00", "02T20:00", "03T08:00", "03T20:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});

it.each(["repeat", "repeat twice daily", "repeat 2 tablets", "repeat 2 blood tests twice daily"])
("keeps unresolved dates off the earlier administration in %s", head => {
  for (const dosage of views(lead + head + " on 31 and 3 February 2027")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[0].syntax!.instructionGraph!.actions[0].args).toContainEqual(
      expect.objectContaining({ role: "time", text: "on 31 and 3 February 2027", authoredPhrase: true }));
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    if (head.includes("blood tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  [lead, "take 2 tablets twice daily ", "from 31 February 2027"],
  [lead, "take 2 tablets twice daily ", "after 31 February 2027"],
  [lead, "2 tablets twice daily ", "starting 31/02/2027"],
  ["", "Take 2 tablets twice daily ", "from 2 and 3 January"],
  [thai, "กิน 2 เม็ด วันละ 2 ครั้ง ", "ตั้งแต่วันที่ 31 กุมภาพันธ์ 2570"],
  [thai, "กิน 2 เม็ด วันละ 2 ครั้ง ", "หลังวันที่ 31/02/2570"]
])("does not start the following cadence without a first date in %s%s%s", (prefix, head, start) => {
  const parsed = parseSig(prefix + head + start, options);
  const clauses = parsed.meta.canonical.clauses;
  const target = clauses[clauses.length - 1];
  expect(target.provisionalSchedule?.frequency).toBe(2);
  expect(target.schedule).toBeUndefined();
  for (const dosage of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(prefix ? [1, 2] : [2]);
    expect(rows[rows.length - 1].schedule).toBeUndefined();
    expect(rows[rows.length - 1].asNeeded).toBeFalsy();
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(start.toLowerCase());
    expect(nextDueDoses(dosage, query)).toEqual(prefix ? ["2027-01-01T00:00:00+00:00"] : []);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains the preceding immediate dose when a following schedule has a real start", () => {
  for (const dosage of views(lead + "take 2 tablets twice daily from 2 January 2027")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(nextDueDoses(dosage, query).map(t => t.slice(8, 16)))
      .toEqual(["01T00:00", "02T08:00", "02T20:00", "03T08:00", "03T20:00", "04T08:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(13);
  }
});
