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

const registered = { code: "inspect", display: "Check", semanticClass: "observe", procedural: true,
  realizer: "object-duration" as const, argumentParser: "object-duration" as const };

it.each([
  "Observe for dizziness twice daily",
  "Observe for dizziness every 6 hours before exercise",
  "Observe for dizziness every 6 hours for 3 days",
  "Observe for dizziness every 6 hours at 8 am",
  "Observe for dizziness PRN every 6 hours",
  "Observe for dizziness daily if dizzy",
  "Monitor for fever daily",
  "Inspect for fever daily",
  "Observe for Zorbix daily"
])("assigns the finding to its monitoring head in %s", source => {
  const options = source.startsWith("Inspect") ? { instructionActionMap: { inspect: registered } } : undefined;
  for (const dosage of views(source, options)) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    const graph = first.syntax?.instructionGraph;
    const args = graph?.actions[0].args;
    expect(args?.[0]).toMatchObject({ role: "object", relation: "for",
      text: source.includes("fever") ? "fever" : source.includes("Zorbix") ? "Zorbix" : "dizziness" });
    expect(args?.some(arg => arg.role === "time")).toBe(true);
    if (source.includes("PRN"))
      expect(args).toContainEqual(expect.objectContaining({ role: "manner", text: "PRN" }));
    if (source.endsWith("if dizzy"))
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    if (source.endsWith("exercise"))
      expect(args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
    if (source.endsWith("days"))
      expect(args).toContainEqual(expect.objectContaining({ role: "duration", relation: "for" }));
    for (const style of ["long", "short"] as const) {
      const en = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(en).not.toMatch(/use the medication/iu);
      expect(en.match(/for (?:dizziness|fever|zorbix)/giu)).toHaveLength(1);
      if (source.includes("dizziness")) {
        const th = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
        expect(th).toContain("สังเกตอาการเวียนศีรษะ");
        if (source.includes("PRN")) expect(th.match(/เมื่อจำเป็น/gu)).toHaveLength(1);
      }
    }
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(first.amounts ?? []).toEqual([]);
    expectNoMedicationSupply(() => calculateTotalUnits({ ...query, dosage }));
  }
});

it.each(["Observe for dizziness", "Observe for dizziness PRN", "Observe for 30 minutes"])(
  "retains a mandatory twice daily dose alongside %s", observation => {
    for (const dosage of views(observation + " once daily and take 1 tablet twice daily")) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      expect(first.amounts?.[0].quantity?.value).toBe(1);
      expect(first.schedule?.recurrence?.frequency).toBe(2);
      expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(["08:00", "20:00", "08:00", "20:00", "08:00", "20:00"]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
    }
  });

it.each(["Observe for 30 minutes daily", "Observe for 3 days twice daily"])(
  "distinguishes the measured monitoring duration in %s", source => {
    for (const dosage of views(source)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "duration", relation: "for" }, { role: "time" }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual([]);
    }
  });

it.each([true, false])("applies definesDose=%s only to an accepted amount", definesDose => {
  const options = { instructionActionMap: { check: { ...registered, acceptsAmount: true, definesDose } } };
  for (const dosage of views(lead + "check glucose daily", options)) {
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
  for (const dosage of views("Check 2 tablets daily at 08:00", options)) {
    if (definesDose) {
      expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(Array(6).fill("08:00"));
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
    } else {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  }
});

it("keeps the authored medication indication and its own dose", () => {
  for (const dosage of views("Take 1 tablet for pain daily")) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(first.asNeeded).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
  }
});

it.each([
  ["Take 1 tablet twice daily and observe for dizziness PRN once daily", "once daily"],
  ["Observe for dizziness PRN 2 times daily and take 1 tablet twice daily", "2 times daily"]
])("keeps the observation's manner and counted time together in %s", (source, time) => {
  expect(parseSig(source).meta.leftoverText).toBeFalsy();
  for (const input of views(source)) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "dizziness" }, { role: "manner", text: "PRN" }, { role: "time", text: time }
    ]);
    expect(row.schedule?.recurrence?.frequency).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(8);
  }
});

it.each([
  ["Take 1 tablet PRN once", 1],
  ["Take 1 tablet PRN only once", 1],
  ["Take 1 tablet as needed one time", 1],
  ["Take 1 tablet if needed 2 times", 2],
  ["Take 1 tablet PRN twice", 2],
  ["Take 1 tablet PRN 2 times only", 2],
  ["กิน 1 เม็ด เมื่อจำเป็น ครั้งเดียว", 1],
  ["กิน 1 เม็ด เมื่อจำเป็น สองครั้ง", 2]
] as const)("keeps the standalone occurrence count without making it daily in %s", (source, count) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const row = course.stages[0].administrations[0];
    expect(row.asNeeded).toBe(true);
    expect(row.syntax?.prn?.reason).toBeUndefined();
    expect(row.schedule?.recurrence?.count).toBe(count);
    expect(row.schedule?.recurrence?.period).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(count);
  }
});

it.each([
  ["Observe for dizziness PRN once and take 1 tablet twice daily", "once", 1],
  ["Take 1 tablet twice daily and observe for dizziness PRN once only", "once only", 1],
  ["Observe for dizziness if needed once and take 1 tablet twice daily", "once", 1],
  ["Observe for dizziness PRN 2 times only and take 1 tablet twice daily", "2 times only", 2],
  ["Take 1 tablet twice daily and observe for dizziness PRN twice", "twice", 2],
  ["ตรวจความดันโลหิต เมื่อจำเป็น ครั้งเดียว และกิน 1 เม็ด วันละ 2 ครั้ง", "ครั้งเดียว", 1],
  ["กิน 1 เม็ด วันละ 2 ครั้ง และตรวจความดันโลหิต เมื่อจำเป็น สองครั้ง", "สองครั้ง", 2]
] as const)("selects the procedure's own occurrence count in %s", (source, text, count) => {
  expect(parseSig(source).meta.leftoverText).toBeFalsy();
  for (const dosage of views(source)) {
    const course = importCanonicalCourse(dosage);
    expect(course.instruction).toBe(source);
    const row = course.stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.count).toBeUndefined();
    expect(row.schedule?.recurrence?.frequency).toBe(2);
    const action = row.syntax?.instructionGraph?.actions[0];
    expect(action?.predicate.semanticClass).toBe("observe");
    const time = action?.args.find(arg => arg.role === "time");
    expect(time).toMatchObject({ text, quantity: { value: count } });
    expect(time?.quantity?.unit).toBeUndefined();
    expect(time?.coding).toBeUndefined();
    expect(source.slice(time!.span!.start, time!.span!.end)).toBe(text);
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(th).toContain(count + " ครั้ง");
    expect(th).not.toMatch(/\b(?:once|twice|times)\b/iu);
    expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(["08:00", "20:00", "08:00", "20:00", "08:00", "20:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
  }
});

it("keeps a provider-defined monitoring count without creating a medication event", () => {
  const options = { instructionActionMap: { inspect: registered } };
  for (const dosage of views("Inspect for fever PRN once", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "fever" }, { role: "manner", asNeeded: true },
      { role: "time", quantity: { value: 1 } }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(row.amounts ?? []).toEqual([]);
    expectNoMedicationSupply(() => calculateTotalUnits({ ...query, dosage }));
  }
});

it.each([
  ["Observe for dizziness PRN on Mondays and take 1 tablet twice daily", "Mondays", "PRN"],
  ["Take 1 tablet twice daily and observe for dizziness PRN once on Mondays", "Mondays", "PRN"],
  ["Observe for dizziness PRN twice on Mondays and take 1 tablet twice daily", "Mondays", "PRN"],
  ["Observe for dizziness PRN on Monday and Friday and take 1 tablet twice daily", "Monday and Friday", "PRN"],
  ["Observe for dizziness if needed every Monday and take 1 tablet twice daily", "every Monday", "if"],
  ["Take 1 tablet twice daily and observe for dizziness if needed at 8 am on Mondays", "Mondays", "if"],
  ["Observe for dizziness PRN on Mondays at 8 am and take 1 tablet twice daily", "Mondays", "PRN"],
  ["Observe for dizziness PRN at 8 am and take 1 tablet twice daily", "8 am", "PRN"],
  ["ตรวจความดันโลหิต เมื่อจำเป็น ทุกวันจันทร์ และกิน 1 เม็ด วันละ 2 ครั้ง", "ทุกวันจันทร์", "when"],
  ["กิน 1 เม็ด วันละ 2 ครั้ง และตรวจความดันโลหิต เมื่อจำเป็น วันละ 1 ครั้ง ทุกวันจันทร์", "ทุกวันจันทร์", "when"],
  ["Inspect for fever PRN on Mondays and take 1 tablet twice daily", "Mondays", "PRN"]
])("keeps a procedure's guarded calendar local in %s", (source, text, guard) => {
  const options = source.startsWith("Inspect") ? { instructionActionMap: { inspect: registered } } : undefined;
  const p = parseSig(source, options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.frequency).toBe(2);
    expect(row.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(row.schedule?.recurrence?.clocks).toBeUndefined();
    const action = graph?.actions[0];
    expect(action?.predicate.semanticClass).toBe("observe");
    const time = action?.args.find(arg => arg.role === "time" && arg.text === text);
    expect(time?.relation).toBe("on");
    expect(source.slice(time!.span!.start, time!.span!.end)).toBe(text);
    if (source.includes("8 am")) expect(action?.args).toContainEqual(expect.objectContaining({
      role: "time", normalized: "08:00:00", text: "8 am"
    }));
    if (guard === "PRN") expect(action?.args).toContainEqual(expect.objectContaining({
      role: "manner", asNeeded: true
    }));
    else expect(graph?.relations?.find(r => r.kind === guard)).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(["08:00", "20:00", "08:00", "20:00", "08:00", "20:00"]);
    expect(calculateTotalUnits({ ...query, durationValue: 7, dosage }).totalUnits).toBe(14);
  }
});

it("keeps the weekday after the second command on that medication", () => {
  for (const dosage of views("Observe for dizziness and take 1 tablet twice daily on Mondays")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.dayOfWeek).toEqual(["mon"]);
    expect(row.syntax?.instructionGraph?.actions[0].args.some(arg => arg.role === "time")).toBe(false);
    expect(calculateTotalUnits({ ...query, durationValue: 7, dosage }).totalUnits).toBe(2);
  }
});
