import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const start = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 18, durationValue: 10,
  durationUnit: FhirPeriodUnit.Day };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  "Take 1 tablet now, take 2 tablets twice daily week 2 onwards take 3 tablets daily",
  "Take 1 tablet now, take 2 tablets twice daily, week 2 onwards take 3 tablets daily",
  "Take 1 tablet now, take 2 tablets twice daily; week 2 onwards take 3 tablets daily",
  "กิน 1 เม็ดทันที, กิน 2 เม็ด วันละ 2 ครั้ง สัปดาห์ที่ 2 เป็นต้นไป กิน 3 เม็ด วันละครั้ง"
])("applies the onset to the following independently timed dose in %s", source => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([2, 1]);
    const [initial, course] = stages[0].administrations, next = stages[1].administrations[0];
    expect([initial, course, next].map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2, 3]);
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(course.schedule?.recurrence?.frequency).toBe(2);
    expect(next.schedule?.recurrence?.frequency).toBe(1);
    expect(stages[1].start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 7 } });
    const due = nextDueDoses(dosage, query);
    expect([due[0], due[14], due[15]]).toEqual([immediate,
      "2027-01-07T20:00:00+00:00", "2027-01-08T09:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 4 }).totalUnits).toBe(17);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(38);
  }
});

it.each([
  "Week two onwards: take 3 tablets daily.",
  "Week 2 onwards take 3 tablets daily",
  "สัปดาห์ที่ 2 เป็นต้นไป กิน 3 เม็ด วันละครั้ง"
])("recognizes an explicit open start without adding a one-week duration in %s", source => {
  for (const dosage of views(source)) {
    const [stage] = importCanonicalCourse(dosage).stages;
    expect(stage.administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
    expect(nextDueDoses(dosage, query)[0]).toBe("2027-01-08T09:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});

it("retains concurrent positions when an explicit conjunction adds the later dose", () => {
  for (const dosage of views("Take 2 tablets twice daily and week 2 onwards take 3 tablets daily")) {
    expect(importCanonicalCourse(dosage).stages.map(stage => stage.administrations.length)).toEqual([2]);
    expect(nextDueDoses(dosage, query).slice(14, 17)).toEqual([
      "2027-01-08T08:00:00+00:00", "2027-01-08T09:00:00+00:00", "2027-01-08T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(49);
  }
});

const lead = "Take 1 tablet now, ", repeat = lead + "repeat 2 tablets twice daily ";
const bare = lead + "repeat twice daily ", procedure = lead + "repeat 2 blood tests twice daily ";
const thai = "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ", thaiBare = "กิน 1 เม็ดทันที, กินซ้ำ วันละ 2 ครั้ง ";
it.each([
  [repeat, "on 2 January 2027", "at 08:00 and 20:00", "PRN"],
  [repeat, "from week 2", "at 08:00 and 20:00", "if vomiting"],
  [repeat, "week 2 onwards", "at 08:00", "PRN"],
  [repeat, "on 2 January 2027", "at 08:00 and 20:00", "if vomiting"],
  [bare, "week 2 onwards", "at 08:00 and 20:00", "PRN"],
  [bare, "from day 2", "at 08:00", "PRN"],
  [thaiBare, "ตั้งแต่วันที่ 2", "เวลา 08:00", "PRN"],
  [procedure, "week 2 onwards", "at 08:00 and 20:00", "PRN"],
  [thai, "วันที่ 2 มกราคม 2570", "เวลา 08:00 และ 20:00", "PRN"],
  [thai, "สัปดาห์ที่ 2 เป็นต้นไป", "เวลา 08:00 และ 20:00", "หากอาเจียน"]
])("keeps the calendar and exact clock arguments on %s%s %s %s", (head, origin, clocks, condition) => {
  for (const dosage of views(head + origin + " " + clocks + " " + condition)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
    expect(row.asNeeded).toBeFalsy();
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const args = graph.actions[0].args;
    if (head === procedure) expect(args[0]).toMatchObject({ role: "object", text: "2 blood tests" });
    else if (head === bare || head === thaiBare) expect(args.find(a => a.role === "amount")).toBeUndefined();
    else expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    const times = args.filter(a => a.role === "time");
    expect(times[0].coding?.code).toBe("BID");
    expect(times[1].text).toBe(origin);
    expect(times.slice(2).map(a => a.normalized)).toEqual(clocks.includes("20:00")
      ? ["08:00:00", "20:00:00"] : ["08:00:00"]);
    if (condition === "PRN") expect(args.find(a => a.role === "manner")?.text).toBe("PRN");
    else expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (head === procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps a separately authored Amount executable outside the bare Repeat clock proof", () => {
  for (const dosage of views("Take 1 tablet now, take 2 tablets twice daily from day 2 at 08:00 PRN")) {
    const stages = importCanonicalCourse(dosage).stages;
    const amounts = [];
    for (const stage of stages) for (const row of stage.administrations)
      amounts.push(row.amounts?.[0].quantity?.value);
    expect(amounts).toEqual([1, 2]);
    expect(stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(nextDueDoses(dosage, query).slice(0, 2)).toEqual([immediate, "2027-01-02T08:00:00+00:00"]);
  }
});

it.each([false, true])("keeps the timed provider dose independent only when definesDose is %s", definesDose => {
  const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const, acceptsAmount: true, definesDose };
  const source = lead + "retake 2 tablets twice daily week 2 onwards at 08:00 and 20:00 PRN";
  for (const dosage of views(source, { instructionActionMap: { retake } })) {
    const due = nextDueDoses(dosage, query);
    if (definesDose) {
      expect(due.slice(0, 3)).toEqual([immediate, "2027-01-08T08:00:00+00:00", "2027-01-08T20:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 13, quantityKind: "maximum" });
    } else {
      expect(due).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each([
  ["Take 1 tablet now, repeat twice daily from day 2 at 08:00 PRN. " +
   "Take 2 tablets now, repeat twice daily from day 2 at 09:00 PRN.", "from day 2"],
  ["กิน 1 เม็ดทันที, กินซ้ำ วันละ 2 ครั้ง ตั้งแต่วันที่ 2 เวลา 08:00 PRN. " +
   "กิน 2 เม็ดทันที, กินซ้ำ วันละ 2 ครั้ง ตั้งแต่วันที่ 2 เวลา 09:00 PRN.", "ตั้งแต่วันที่ 2"]
])("keeps both original immediate Amounts and their own indicated Repeat Clocks in %s", (source, onset) => {
  for (const dosage of views(source)) {
    const rows = [];
    for (const stage of importCanonicalCourse(dosage).stages)
      for (const row of stage.administrations) rows.push(row);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["IMD"], ["IMD"]]);
    expect(rows.map(row => row.asNeeded ?? false)).toEqual([false, false]);
    for (let i = 0; i < rows.length; i++) {
      const args = rows[i].syntax!.instructionGraph!.actions[0].args;
      expect(args.map(arg => arg.role)).toEqual(["time", "time", "time", "manner"]);
      expect(args[1].text).toBe(onset);
      expect(args[2].normalized).toBe(i === 0 ? "08:00:00" : "09:00:00");
      expect(args[3].text).toBe("PRN");
    }
    expect(nextDueDoses(dosage, query)).toEqual([immediate, immediate]);
  }
});
