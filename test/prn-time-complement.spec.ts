import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.canonical.course?.instruction).toBe(source);
  return [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 1 };

describe("PRN time complements", () => {
  it.each([
    ["Take 1 tablet as needed at bedtime.", "HS", "22:00"],
    ["Take 1 tablet PRN at 22:00.", undefined, "22:00"],
    ["Take 1 tablet as needed before breakfast.", "ACM", "07:30"],
    ["Take 1 tablet as needed 30 minutes before breakfast.", "ACM", "07:30"],
    ["Take 1 tablet prn after dinner.", "PCV", "19:00"],
    ["Take 1 tablet if needed in the morning.", "MORN", "08:00"],
    ["กิน 1 เม็ด เมื่อจำเป็น ก่อนนอน", "HS", "22:00"],
    ["กิน 1 เม็ด เมื่อจำเป็น เวลา 22:00", undefined, "22:00"]
  ] as const)("preserves the original time and no false indication in %s", (source, anchor, time) => {
    for (const input of views(source)) {
      const stages = importCanonicalCourse(input).stages;
      const rows: typeof stages[number]["administrations"] = [];
      for (const stage of stages) for (const row of stage.administrations) rows.push(row);
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].syntax?.prn?.reason).toBeUndefined();
      if (anchor) expect(rows[0].schedule?.recurrence?.anchors).toEqual([anchor]);
      if (source.includes("30 minutes")) expect(rows[0].schedule?.recurrence?.offset).toBe(30);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T" + time + ":00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "maximum" });
    }
  });

  it("keeps a bounded course without inventing a frequency or indication", () => {
    for (const input of views("Take 1 tablet as needed for 7 days.")) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason).toBeUndefined();
      expect(row.schedule?.recurrence?.courseLength?.value).toBe(7);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/frequency|timing|dosing time/i);
    }
  });

  it.each(["night sweats", "morning sickness", "at rest", "after breakfast"])("preserves the registered indication %s", reason => {
    const coding = { system: "urn:clinic", code: "ZZ" };
    for (const input of views("Take 1 tablet as needed for " + reason + ".", { prnReasonMap: { [reason]: { text: reason, coding } } })) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason).toMatchObject({ text: reason, coding });
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it.each(["for pain at bedtime", "at bedtime for pain", "for pain in the morning"])("keeps just the indication in %s", phrase => {
    for (const input of views("Take 1 tablet as needed " + phrase + ".")) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.syntax?.prn?.reason?.text).toBe("pain");
      expect(row.schedule?.recurrence?.anchors).toEqual([phrase.includes("morning") ? "MORN" : "HS"]);
    }
  });

  it.each([
    ["Take 1 tablet after intercourse PRN for pain.", "after", "intercourse", "pain"],
    ["Take 1 tablet as needed after intercourse.", "after", "intercourse", undefined],
    ["Take 1 tablet if needed before exercise.", "before", "exercise", undefined],
    ["Take 1 tablet 30 minutes before exercise prn", "before", "exercise", undefined],
    ["กิน 1 เม็ด หลังมีเพศสัมพันธ์ เมื่อจำเป็น", "after", "intercourse", undefined],
    ["กิน 1 เม็ด เมื่อจำเป็น ก่อนออกกำลังกาย", "before", "exercise", undefined]
  ] as const)("separates the Activity from the indication in %s", (source, relation, activity, reason) => {
    const parsed = parseSig(source);
    const r6 = structuredClone(parsed.fhirNext);
    for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
      structuredClone(toFhirR5Dosages(r6))]) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.amounts?.map(amount => amount.quantity))
        .toEqual([expect.objectContaining({ value: 1, unit: "tab" })]);
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason?.text).toBe(reason);
      expect(row.schedule?.recurrence?.activityTiming).toEqual([
        expect.objectContaining({ relation, activity: expect.objectContaining({ text: activity }) })
      ]);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.split(relation + " " + activity)).toHaveLength(2);
      expect(text.split("as needed")).toHaveLength(2);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("keeps only the full registered Activity inside its lexical action", () => {
    const source = "Take 1 tablet after intercourse PRN for pain.";
    const clause = parseSig(source).meta.canonical.clauses[0];
    const action = clause.instructionGraph?.actions[0];
    expect(action?.sourceText).toBe("Take 1 tablet after intercourse");
    const actual = action?.args.find(arg => arg.role === "activity");
    expect(actual).toMatchObject({ conceptId: "intercourse", text: "intercourse" });
    expect(source.slice(actual!.span!.start, actual!.span!.end)).toBe("intercourse");
    expect(clause.prn?.reason?.text).toBe("pain");
  });
});

it.each([
  ["Take 1 tablet PRN once on Mondays", 4, undefined],
  ["Take 1 tablet PRN twice on Mondays", 8, undefined],
  ["Take 1 tablet as needed 2 times on Mondays and Fridays", 16, undefined],
  ["Take 1 tablet if needed 2 times every Wednesday", 8, undefined],
  ["Take 1 tablet PRN for dizziness 2 times on Mondays", 8, "dizziness"],
  ["Take 1 tablet PRN once on Fridays for 3 weeks", 3, undefined],
  ["กิน 1 เม็ด เมื่อจำเป็น ทุกวันจันทร์", 4, undefined],
  ["กิน 1 เม็ด เมื่อจำเป็น 2 ครั้ง ทุกวันจันทร์", 8, undefined],
  ["กิน 1 เม็ด ถ้าจำเป็น สองครั้งทุกวันจันทร์", 8, undefined],
  ["Take 1 tablet PRN once on Monday", 1, undefined],
  ["Take 1 tablet PRN once only on Mondays", 1, undefined]
] as const)("distinguishes repeated weekdays from one occurrence in %s", (source, total, reason) => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 20, durationValue: 28, durationUnit: FhirPeriodUnit.Day };
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const row = course.stages[0].administrations[0];
    expect(row.asNeeded).toBe(true);
    expect(row.syntax?.prn?.reason?.text).toBe(reason);
    const recurrence = row.schedule?.recurrence;
    expect(recurrence?.count).toBe(total === 1 ? 1 : undefined);
    expect(recurrence?.dayOfWeek).toEqual(total === 16 ? ["mon", "fri"] :
      source.includes("Wednesday") ? ["wed"] : source.includes("Fridays") ? ["fri"] : ["mon"]);
    const due = nextDueDoses(input, query);
    expect(due).toHaveLength(total === 1 || total === 3 ? total : 20);
    if (total === 16) expect(due.slice(0, 5).map(t => t.slice(0, 10))).toEqual([
      "2027-01-04", "2027-01-04", "2027-01-08", "2027-01-08", "2027-01-11"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: total, quantityKind: "maximum" });
  }
});

it.each(["Mondays", "twice on Mondays", "Koryl Mondays"])("preserves a registered weekday indication in %s", text => {
  const coding = { system: "urn:test", code: "weekly" };
  for (const input of views("Take 1 tablet PRN " + text, { symptomMap: { [text]: { text, coding } } })) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.syntax?.prn?.reason).toMatchObject({ text, coding });
    expect(row.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

const start = "2027-01-04T00:00:00Z";
const fourWeeks = { from: start, orderedAt: start, timeZone: "UTC", limit: 5,
  durationValue: 28, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["กิน 1 เม็ด เมื่อจำเป็น ทุกวันจันทร์และวันศุกร์", 8],
  ["กิน 1 เม็ด ถ้าจำเป็น วันจันทร์และวันศุกร์", 8],
  ["กิน 1 เม็ด เมื่อจำเป็น สองครั้ง ทุกวันจันทร์ และวันศุกร์", 16],
  ["กิน 1 เม็ด เมื่อจำเป็น วันละ 2 ครั้ง วันจันทร์และวันศุกร์", 16],
  ["กิน 1 เม็ด เมื่อจำเป็น ทุกวันจันทร์และทุกวันศุกร์", 8]
] as const)("selects coordinated weekdays outside the need predicate in %s", (source, total) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].syntax?.prn?.reason).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.dayOfWeek).toEqual(["mon", "fri"]);
    expect(calculateTotalUnits({ ...fourWeeks, dosage })).toMatchObject({ totalUnits: total, quantityKind: "maximum" });
  }
});

it.each([
  ["Take 1 tablet PRN on Monday or Friday", 2, 4, undefined],
  ["Take 1 tablet if needed on Monday or Wednesday or Friday", 3, 4, undefined],
  ["Take 1 tablet if dizzy on Monday or Friday", 2, 4, "dizziness"],
  ["Take 1 tablet PRN for pain at 8 am or 9 am", 2, 28, "pain"],
  ["Take 1 tablet if Corvia on Monday or Friday", 2, 4, "Corvia"],
  ["กิน 1 เม็ด เมื่อจำเป็น วันจันทร์หรือวันศุกร์", 2, 4, undefined],
  ["กิน 1 เม็ด เมื่อจำเป็น เวลา 8:00 หรือ 9:00", 2, 28, undefined]
] as const)("shares the need across omitted heads in %s", (source, count, total, reason) => {
  const coding = { system: "urn:test", code: "cv" };
  const options = reason === "Corvia" ? { symptomMap: { Corvia: { text: "Corvia", coding } } } : undefined;
  const p = parseSig(source, options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(count);
    expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(1);
    expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(count);
    expect(() => calculateTotalUnits({ ...fourWeeks, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const row of rows) {
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason?.text).toBe(reason);
      if (options) expect(row.syntax?.prn?.reason?.coding).toMatchObject(coding);
      expect(row.amounts?.[0].quantity?.value).toBe(1);
      const choice = row.choice!;
      const selected = { ...fourWeeks, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits({ ...selected, dosage })).toMatchObject({ totalUnits: total, quantityKind: "maximum" });
      expect(nextDueDoses(dosage, selected)).toHaveLength(5);
    }
  }
});

it.each(["2 tablets", "take 1 tablet"])("keeps the explicit alternative independent for %s", amount => {
  for (const dosage of views("Take 1 tablet PRN on Monday or " + amount + " on Friday")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => !!row.asNeeded)).toEqual([true, false]);
    const choice = rows[1].choice!;
    expect(calculateTotalUnits({ ...fourWeeks, dosage, alternativeChoices: { [choice.groupId]: choice.branchId } }))
      .toMatchObject({ totalUnits: amount === "2 tablets" ? 8 : 4, quantityKind: "scheduled" });
  }
});

it.each([
  ["Take 1 tablet at 8 am PRN or 9 am", "08:00:00", "09:00:00", undefined],
  ["Take 1 tablet at 08:00 as needed or 09:00", "08:00:00", "09:00:00", undefined],
  ["Take 1 tablet at 8 am if needed or 9 pm", "08:00:00", "21:00:00", undefined],
  ["Take 1 tablet at 8 am if dizzy or 9 am", "08:00:00", "09:00:00", "dizziness"],
  ["Take 1 tablet at 8 am PRN pain or 9 am", "08:00:00", "09:00:00", "pain"],
  ["Take 1 tablet PRN or 9 am", undefined, "09:00:00", undefined],
  ["กิน 1 เม็ด เวลา 8:00 เมื่อจำเป็น หรือ 9:00", "08:00:00", "09:00:00", undefined]
] as const)("keeps the following clock out of the PRN reason and amount in %s", (source, first, second, reason) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 1]);
    expect(rows.map(r => r.schedule?.recurrence?.clocks?.[0])).toEqual([first, second]);
    expect(rows.map(r => !!r.asNeeded)).toEqual([true, false]);
    expect(rows[0].syntax?.prn?.reason?.text).toBe(reason);
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    expect(() => nextDueDoses(dosage, fourWeeks))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const choice = rows[1].choice!;
    const selected = { ...fourWeeks, alternativeChoices: { [choice.groupId]: choice.branchId } };
    expect(nextDueDoses(dosage, selected)[0].slice(11, 19)).toBe(second);
    expect(calculateTotalUnits({ ...selected, dosage })).toMatchObject({ totalUnits: 28, quantityKind: "scheduled" });
  }
});

it("keeps both points of a conjunctive clock list around a need", () => {
  for (const dosage of views("Take 1 tablet at 8 am PRN and 9 am")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.prn?.reason).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "09:00:00"]);
    expect(calculateTotalUnits({ ...fourWeeks, dosage })).toMatchObject({ totalUnits: 56, quantityKind: "maximum" });
  }
});

it.each([
  ["กิน 1 เม็ด วันจันทร์ เมื่อจำเป็น หรือวันศุกร์", undefined, false, undefined],
  ["กิน 1 เม็ด วันจันทร์ เมื่อมีไข้ หรือวันศุกร์", "มีไข้", false, undefined],
  ["กิน 1 เม็ด วันจันทร์ ถ้าปวด หรือวันศุกร์ เมื่อมีไข้", "ปวด", true, "มีไข้"],
  ["Take 1 tablet on Monday if needed or Friday if fever", undefined, true, "fever"],
  ["Take 1 tablet on Monday if dizzy or Friday if fever", "dizziness", true, "fever"],
  ["Take 1 tablet on Monday if Corvia or Friday if fever", "Corvia", true, "fever"],
  ["Take 1 tablet at 8 am if dizzy or 9 am if fever", "dizziness", true, "fever"],
  ["กิน 1 เม็ด เวลา 8:00 ถ้าปวด หรือ 9:00 เมื่อมีไข้", "ปวด", true, "มีไข้"]
] as const)("keeps a need between two selected times local in %s", (source, first, needed, second) => {
  const coding = { system: "urn:clinic", code: "cv" };
  const options = first === "Corvia" ? { symptomMap: { Corvia: { text: "Corvia", coding } } } : undefined;
  const p = parseSig(source, options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => !!r.asNeeded)).toEqual([true, needed]);
    expect(rows.map(r => r.syntax?.prn?.reasons?.map(reason => reason.text) ?? []))
      .toEqual([first ? [first] : [], second ? [second] : []]);
    if (options) expect(rows[0].syntax?.prn?.reason?.coding).toMatchObject(coding);
    const clock = source.includes("8 am") || source.includes("8:00");
    expect(rows.map(r => clock ? r.schedule?.recurrence?.clocks : r.schedule?.recurrence?.dayOfWeek))
      .toEqual(clock ? [["08:00:00"], ["09:00:00"]] : [["mon"], ["fri"]]);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(() => calculateTotalUnits({ dosage, ...fourWeeks }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (let i = 0; i < rows.length; i++) {
      const choice = rows[i].choice!;
      const selected = { ...fourWeeks, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const due = nextDueDoses(dosage, selected)[0];
      expect(clock ? due.slice(11, 16) : due.slice(8, 10)).toBe(clock ? ["08:00", "09:00"][i] : ["04", "08"][i]);
      expect(calculateTotalUnits({ dosage, ...selected })).toMatchObject({
        totalUnits: clock ? 28 : 4, quantityKind: i === 0 || needed ? "maximum" : "scheduled"
      });
    }
  }
});

it("keeps each clinic-coded indication on its own clock alternative", () => {
  const coding = (code: string) => ({ system: "urn:clinic:findings", code });
  const options = { symptomMap: {
    Corvia: { text: "Corvia", coding: coding("A") },
    Alvex: { text: "Alvex", coding: coding("B") }
  } };
  for (const input of views("Take 2 tablets at 07:10 if Corvia or 17:40 if Alvex", options)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(row => [row.amounts?.[0].quantity?.value, row.schedule?.recurrence?.clocks,
      row.asNeeded, row.syntax?.prn?.reason?.coding])).toEqual([
      [2, ["07:10:00"], true, coding("A")], [2, ["17:40:00"], true, coding("B")]
    ]);
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
  }
});

it.each([
  ["Take 1 tablet at 8 am if dizzy or 9 am if fever. Take 2 tablets at 3 pm if fever or 4 pm if dizzy",
    ["08:00:00", "09:00:00", "15:00:00", "16:00:00"], ["dizziness", "fever", "fever", "dizziness"]],
  ["กิน 1 เม็ด เวลา 8:00 ถ้าปวด หรือ 9:00 เมื่อมีไข้. กิน 2 เม็ด เวลา 13:00 เมื่อมีไข้ หรือ 14:00 ถ้าปวด",
    ["08:00:00", "09:00:00", "13:00:00", "14:00:00"], ["ปวด", "มีไข้", "มีไข้", "ปวด"]]
] as const)("closes separately indicated clock choices at each measured sentence in %s", (source, clocks, needs) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    const rows: typeof stages[number]["administrations"] = [];
    for (const stage of stages) for (const row of stage.administrations) rows.push(row);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 1, 2, 2]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks?.[0])).toEqual(clocks);
    expect(rows.map(row => row.asNeeded && row.syntax?.prn?.reason?.text)).toEqual(needs);
    const groups = rows.map(row => row.choice?.groupId);
    expect(groups[0]).toBeDefined();
    expect(groups[2]).toBeDefined();
    expect(groups).toEqual([groups[0], groups[0], groups[2], groups[2]]);
    expect(groups[0]).not.toBe(groups[2]);
  }
});

it("does not steal a standing dose into the preceding indicated clock choice", () => {
  for (const dosage of views("Take 1 tablet at 8 am if dizzy or 9 am if fever. Take 2 tablets at 3 pm daily")) {
    const stages = importCanonicalCourse(dosage).stages;
    const rows: typeof stages[number]["administrations"] = [];
    for (const stage of stages) for (const row of stage.administrations) rows.push(row);
    expect(rows.map(row => !!row.asNeeded)).toEqual([true, true, false]);
    expect(rows[2].choice).toBeUndefined();
    expect(rows[2].amounts?.[0].quantity?.value).toBe(2);
    expect(rows[2].schedule?.recurrence?.clocks).toEqual(["15:00:00"]);
  }
});

it("retains a day condition and an explicitly selected indication within a predicate", () => {
  const source = "กิน 1 เม็ด วันจันทร์ เมื่อมีไข้หรือวันศุกร์";
  const symptomMap = { วันศุกร์: { text: "วันศุกร์", coding: { system: "urn:test", code: "fri" } } };
  for (const p of [parseSig("กิน 1 เม็ด วันจันทร์ ถ้าเป็นวันจันทร์หรือวันศุกร์"), parseSig(source, { symptomMap })]) {
    const rows = p.meta.canonical.course!.stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].predicate).toMatchObject({ kind: "any", conditions: [{}, { text: "วันศุกร์" }] });
  }
});

it.each([
  ["Take 1 tablet in the morning PRN or evening", "EVE", undefined, false, undefined],
  ["Take 1 tablet in the morning if needed or at bedtime", "HS", undefined, false, undefined],
  ["Take 1 tablet in the morning if dizzy or evening if fever", "EVE", "dizziness", true, "fever"],
  ["กิน 1 เม็ด ตอนเช้า เมื่อมีไข้ หรือเย็น", "EVE", "มีไข้", false, undefined],
  ["กิน 1 เม็ด เมื่อจำเป็น ตอนเช้าหรือเย็น", "EVE", undefined, true, undefined],
  ["กิน 1 เม็ด ตอนเช้า ถ้าปวด หรือเย็นเมื่อมีไข้", "EVE", "ปวด", true, "มีไข้"]
] as const)("selects complete daypart alternatives around a need in %s", (source, anchor, first, needed, second) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  const eventClock = { MORN: "07:15", EVE: "18:45", HS: "22:30" };
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], [anchor]]);
    expect(rows.map(row => !!row.asNeeded)).toEqual([true, needed]);
    expect(rows.map(row => row.syntax?.prn?.reasons?.map(r => r.text) ?? []))
      .toEqual([first ? [first] : [], second ? [second] : []]);
    expect(() => nextDueDoses(dosage, { ...fourWeeks, eventClock }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (let i = 0; i < rows.length; i++) {
      const c = rows[i].choice!;
      const query = { ...fourWeeks, eventClock, alternativeChoices: { [c.groupId]: c.branchId } };
      expect(nextDueDoses(dosage, query)[0].slice(11, 16)).toBe(i ? eventClock[anchor] : eventClock.MORN);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
        totalUnits: 28, quantityKind: !i || needed ? "maximum" : "scheduled"
      });
    }
  }
});

it.each(["night sweats", "morning sickness"])("preserves a coordinated indication beginning with a daypart in %s", reason => {
  const coding = { system: "urn:example", code: "symptom" };
  for (const options of [undefined, { symptomMap: { [reason]: { text: reason, coding } } }]) {
    for (const dosage of views("Take 1 tablet in the morning PRN for pain or " + reason, options)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      const reasons = rows[0].syntax?.prn?.reasons;
      expect(reasons?.map(r => r.text)).toEqual(["pain", reason]);
      if (options) expect(reasons?.[1].coding).toMatchObject(coding);
    }
  }
});

it("keeps the indication of an untimed alternative and requires timing to quantify it", () => {
  for (const dosage of views("Take 1 tablet PRN for pain or night if cough")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.syntax?.prn?.reasons?.map(reason => reason.text))).toEqual([["pain"], ["cough"]]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([undefined, ["NIGHT"]]);
    const c = rows[0].choice!;
    const query = { ...fourWeeks, alternativeChoices: { [c.groupId]: c.branchId } };
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains the actual amount following a need and a disjunction", () => {
  for (const dosage of views("Take 1 tablet at 8 am PRN or 2 tablets at 9 am")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(r => r.schedule?.recurrence?.clocks?.[0])).toEqual(["08:00:00", "09:00:00"]);
  }
});
