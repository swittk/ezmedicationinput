import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["กินครั้งละ 1 เม็ด ทุกวันจันทร์และศุกร์", "th", "connector", "ครั้งละ"],
  ["Take by mouth 1 tablet on Monday and Friday", "en", "route", "by mouth"],
  ["Take 1 tablet by mouth on Monday and Friday", "en", "route", "by mouth"]
] as const)("keeps the measured head and both weekdays in %s", (source, locale, category, text) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  const evidence = p.meta.canonical.clauses[0].evidence;
  expect(evidence.some(e => e.lexicalCategory === category && e.spans.some(s => s.text === text))).toBe(true);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(view)).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
    expect(row.target).toBeUndefined();
    expect(row.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "fri"]);
  }
});

it.each([
  ["Take by mouth 1 tablet on Monday and Wednesday and Friday", "en"],
  ["กินครั้งละ 1 เม็ด ทุกวันจันทร์และพุธและศุกร์", "th"]
] as const)("keeps all three weekdays on the same measured dose in %s", (source, locale) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = structuredClone(view);
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed", "fri"]);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(0, 10)))
      .toEqual(["2027-01-04", "2027-01-06", "2027-01-08"]);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it.each([
  ["Take 1 mL at 06:00. Take 2 mL at 08:00. Hold 2 mL on Wednesday. Hold 1 mL on Tuesday.", "en"],
  ["Take 1 mL at 06:00 and 2 mL at 08:00. Hold 2 mL on Wednesday. Hold 1 mL on Tuesday.", "en"],
  ["Take 1 mL at 06:00. Take 2 mL at 08:00. Hold 0.001 L on Tuesday. Hold 0.002 L on Wednesday.", "en"],
  ["กิน 1 เม็ด เวลา 06:00. กิน 2 เม็ด เวลา 08:00. งด 2 เม็ด วันพุธ. งด 1 เม็ด วันอังคาร.", "th"],
  ["กิน 1 มล เวลา 06:00 น. กิน 2 มล เวลา 08:00 น. งด 2 มล วันพุธ. งด 1 มล วันอังคาร.", "th"]
] as const)("binds each retrospective hold to its authored measured recipient: %s", (source, locale) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0].quantity.value, r.excludedWeekdays])).toEqual([[1, ["tue"]], [2, ["wed"]]]);
    const due = nextDueDosesDetailed(dosage, query).map(d => d.time.slice(5, 16)).filter(t => t < "01-11");
    expect(due).toHaveLength(12);
    expect(due).not.toContain("01-05T06:00");
    expect(due).not.toContain("01-06T08:00");
    expect(due).toContain("01-05T08:00");
    expect(due).toContain("01-06T06:00");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(18);
  }
});

it("keeps a duplicate measured recipient unresolved instead of excluding both scheduled doses", () => {
  const p = parseSig("Take 1 mL at 06:00. Take 1 mL at 08:00. Hold 1 mL on Wednesday.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(2);
    expect(rows.every(r => !r.excludedWeekdays?.length)).toBe(true);
    expect(rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).map(a => a.predicate.lemma)).toContain("hold");
  }
});

it.each([" น.", "."])("keeps four separately selected calendar restrictions on distinct recipients with %s", ending => {
  const source = "กิน 1 มล เวลา 06:00 น. กิน 2 มล เวลา 07:00 น. กิน 3 มล เวลา 08:00 น. กิน 4 มล เวลา 09:00 น. " +
    "งด 4 มล วันเสาร์. งด 3 มล วันศุกร์. งด 2 มล วันพุธ. งด 1 มล วันอังคาร.";
  const p = parseSig(source.replaceAll(" น.", ending), { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 32, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0].quantity.value, r.excludedWeekdays])).toEqual([
      [1, ["tue"]], [2, ["wed"]], [3, ["fri"]], [4, ["sat"]]
    ]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(60);
    expect(nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11")).toHaveLength(24);
  }
});

it("retains an ambiguous measured hold as advice without losing the other executable hold", () => {
  const source = "กิน 1 มล เวลา 06:00. กิน 1 มล เวลา 07:00. กิน 2 มล เวลา 08:00. " +
    "งด 2 มล วันพุธ. งด 1 มล วันอังคาร.";
  const parsed = parseSig(source, { locale: "th" }), from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 24, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.excludedWeekdays ?? [])).toEqual([[], [], ["wed"]]);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .some(action => action.sourceText?.includes("วันอังคาร"))).toBe(true);
    const due = nextDueDosesDetailed(dosage, query).map(d => d.time.slice(5, 16)).filter(t => t < "01-11");
    expect(due).toHaveLength(20);
    expect(due).toContain("01-05T06:00");
    expect(due).toContain("01-05T07:00");
    expect(due).not.toContain("01-06T08:00");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(26);
  }
});

it.each([
  ["กิน 1 มล เวลา 06:00. งด 1 มล วันอังคาร. กิน 1 มล เวลา 08:00. งด 1 มล วันพุธ.", [["tue"], ["wed"]]],
  ["กิน 1 มล เวลา 06:00. กิน 1 มล เวลา 08:00. งด 1 มล เวลา 08:00 วันอังคาร.", [[], ["tue"]]]
] as const)("keeps explicitly distinguished equal-dose recipients in %s", (source, expected) => {
  const p = parseSig(source, { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(view)).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.excludedWeekdays ?? [])).toEqual(expected);
    expect(rows.map(r => r.schedule?.recurrence?.clocks?.map(clock => clock.slice(0, 5)))).toEqual([["06:00"], ["08:00"]]);
  }
});
