import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";
import { expectNoMedicationSupply } from "./helpers/expect-no-medication-supply";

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

const check = "Check blood pressure";
const interval = " every 6 hours before exercise";
const registered = { code: "inspect", display: "Check", semanticClass: "observe", procedural: true,
  realizer: "object-duration" as const, argumentParser: "object-duration" as const };

it.each([
  check + interval, "Monitor blood pressure" + interval, "Observe blood pressure" + interval,
  "Inspect blood pressure" + interval, "ตรวจความดันโลหิต ทุก 6 ชั่วโมง ก่อนออกกำลังกาย",
  "สังเกตอาการ ทุก 6 ชั่วโมง", "Check 2 tablets daily"
])("keeps an observation's own recurrence off the medication schedule in %s", source => {
  const custom = source.startsWith("Inspect");
  const options = custom ? { instructionActionMap: { inspect: registered } } : undefined;
  for (const dosage of views(source, options)) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    const action = first.syntax?.instructionGraph?.actions[0];
    expect(action?.predicate.semanticClass).toBe("observe");
    if (custom) expect(action?.predicate.lemma).toBe("inspect");
    expect(action?.args.some(a => a.role === "time")).toBe(true);
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(first.amounts ?? []).toEqual([]);
    expectNoMedicationSupply(() => calculateTotalUnits({ ...query, dosage }));
    const thai = source.charCodeAt(0) > 127;
    for (const style of ["long", "short"] as const) {
      const label = formatSig(dosage, style, { locale: thai ? "th" : "en", realizationMode: "normalized" });
      expect(label).toContain(thai ? "ทุก 6 ชั่วโมง" : source.endsWith("daily") ? "daily" : "every 6 hours before exercise");
      if (source.startsWith("ตรวจ")) expect(label).toContain("ตรวจความดันโลหิตทุก 6 ชั่วโมงก่อนออกกำลังกาย");
    }
  }
});

it.each([
  check + interval, check + " daily at 08:00", check + " at 08:00 every day",
  "Monitor glucose every 6 hours at 8 am", check + " every 6 hours and take 1 tablet at 08:00"
])("keeps the preceding immediate tablet independent of %s", source => {
  const additional = source.includes("and take");
  for (const dosage of views(lead + source)) {
    const due = nextDueDoses(dosage, query);
    expect(due[0]).toBe(immediate);
    if (additional) expect(due.slice(1).map(d => d.slice(11, 16))).toEqual(Array(5).fill("08:00"));
    else expect(due).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(additional ? 5 : 1);
  }
});

it.each([" if needed daily at 8 am", " daily at 8 am if needed"])(
  "retains the predicate on a locally clocked observation%s", suffix => {
    for (const dosage of views(check + suffix)) {
      const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
        toActionIndex: 0, condition: { conceptId: "needed" }
      });
      expect(graph?.actions[0].args.map(a => a.role)).toEqual(["object", "time", "time"]);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      for (const style of ["long", "short"] as const)
        expect(formatSig(dosage, style, { locale: "en", realizationMode: "normalized" }))
          .toContain("Check blood pressure once daily at 08:00:00 if needed");
    }
  });

it("keeps a second directive's selected clock separate from the observation", () => {
  for (const dosage of views(check + " daily at 08:00 and take 1 tablet at 18:00")) {
    expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(Array(6).fill("18:00"));
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
    expect(formatSig(dosage, "short", { locale: "en", realizationMode: "normalized" }))
      .toContain("Check blood pressure once daily at 08:00:00 and take 1 tablet");
  }
});

it("realizes the selected companion once", () => {
  for (const dosage of views("Check with your doctor before taking"))
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Check with your doctor before taking medication.");
});

it.each(["Take 1 tablet 1-2 hours after clinic check BID", "รับประทาน 1 เม็ด 1-2 ชั่วโมง ก่อนตรวจพิเศษ วันละ 2 ครั้ง"])(
  "does not make an event nominal into a directive in %s", source => {
    for (const dosage of views(source)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.syntax?.instructionGraph?.actions.some(a => a.predicate.semanticClass === "observe")).toBeFalsy();
      expect(first.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(first.provisionalSchedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(first.schedule).toBeUndefined();
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each([
  [check + " if needed daily before exercise", "en", "once daily before exercise if needed"],
  [check + " if needed at bedtime every 6 hours", "en", "every 6 hours at bedtime if needed"],
  ["ตรวจความดันโลหิต ถ้าจำเป็น ทุก 6 ชั่วโมง ก่อนออกกำลังกาย", "th",
    "ตรวจความดันโลหิตทุก 6 ชั่วโมงก่อนออกกำลังกายถ้าจำเป็น"]
])("keeps the condition attached as the observation selects its activity in %s", (source, locale, expected) => {
  for (const dosage of views(source)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(nextDueDoses(dosage, query)).toEqual([]);
    for (const style of ["long", "short"] as const)
      expect(formatSig(dosage, style, { locale, realizationMode: "normalized" })).toContain(expected);
  }
});

it("honors an explicit provider dose license", () => {
  const options = { instructionActionMap: { check: { ...registered, acceptsAmount: true, definesDose: true } } };
  for (const dosage of views("Check 2 tablets daily at 08:00", options)) {
    expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(Array(6).fill("08:00"));
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
  }
});

it.each(["2 blood tests", "a repeat blood test"])("assigns %s and its interval to the procedure", object => {
  for (const dosage of views(lead + "then have " + object + " every 6 hours")) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    const action = first.syntax?.instructionGraph?.actions[0];
    expect(action?.args.map(arg => [arg.role, arg.text])).toEqual([
      ["object", object], ["time", "every 6 hours"]
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("have " + object + " every 6 hours");
  }
});

it("recognizes a complete measured tablet dose in the same complement position", () => {
  for (const dosage of views("Have 2 tablets daily")) {
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("2 tablets");
  }
});

it("prints the single measured argument of a registered object-duration action", () => {
  const options = { instructionActionMap: { inspect: { ...registered, definesDose: true, acceptsAmount: true } } };
  const result = parseSig("inspect 2 tablets daily", options);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const action = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
    expect(action?.args.map(arg => arg.role)).toEqual(["amount"]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe("Check 2 tablets once daily.");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toBe("Check 2 เม็ด วันละครั้ง.");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
  }
});

it.each([
  ["2 blood tests every morning at 08:00 for 3 days PRN", "2 blood tests", "every morning", true, true],
  ["a blood test every day at 08:00 for 3 days", "a blood test", "every day", false, true],
  ["a blood test at 08:00 PRN", "a blood test", "", true, false]
] as const)("keeps the clock and qualifiers on %s", (phrase, object, cadence, prn, course) => {
  const result = parseSig(lead + "then have " + phrase);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const stage = importCanonicalCourse(dosage).stages[0];
    const action = stage.administrations[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "have");
    const args = action?.args.map(arg => [arg.role, arg.text]);
    expect(args).toContainEqual(["object", object]);
    expect(args).toContainEqual(["time", "08:00"]);
    if (cadence) expect(args).toContainEqual(["time", cadence]);
    if (prn) expect(args).toContainEqual(["manner", "PRN"]);
    if (course) expect(args).toContainEqual(["duration", "for 3 days"]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })
      .match(/every morning/gi)?.length ?? 0).toBe(cadence === "every morning" ? 1 : 0);
  }
});

it("keeps the measured dose and its daily clock together before an indication", () => {
  const parsed = parseSig(lead + "then have 2 tablets every morning at 09:15 PRN fever");
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(2);
    expect(stages[1].administrations[0].schedule?.recurrence?.clocks).toEqual(["09:15:00"]);
    expect(nextDueDoses(dosage, query).slice(0, 2)).toEqual([immediate, "2027-01-01T09:15:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("9:15 am as needed for fever");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("09:15 ใช้เมื่อมีไข้");
  }
});
