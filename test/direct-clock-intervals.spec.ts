import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse, type ParseOptions,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";
import {
  buildConditionAllocationUnresolvedExtension, conditionAllocationTargetFromExtension,
  CONDITION_ALLOCATION_UNRESOLVED_EXTENSION_URL
} from "../src/fhir";

function orders(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

describe("Direct clock intervals and independent amounts", () => {
  it("retains the clinic call and its clock window without scheduling medication", () => {
    const original = orders("Call the clinic 8 pm to 10 pm.");
    const labels = new Set(original.flatMap(order => (["en", "th"] as const).map(locale =>
      formatSig(order, "long", {locale, realizationMode: "normalized"}))));
    for (const order of [...original, ...[...labels].flatMap(label => orders(label))]) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
      expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toMatchObject([{
        predicate: {lemma: "call"}, args: [
          {role: "object", conceptId: "clinic"}, {role: "time", normalized: "20:00:00–22:00:00"}
        ]
      }]);
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(calculateTotalUnits({...query, dosage: order}).totalUnits).toBe(0);
    }
  });

  it.each([
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์",
    "รับประทาน 1 เม็ด เวลา 21:00 งดให้ยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์",
    "รับประทาน 1 เม็ด เวลา 21:00 ไม่ต้องให้ยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์",
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 เม็ด หลัง 20:00 ถึง 22:00 วันศุกร์",
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา ๑ เม็ด ก่อน ๒๐:๐๐ ถึง ๒๒:๐๐ วันศุกร์",
    "Take 1 tablet at 9 pm. Withhold 1 tab before 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Skip 1 tab before 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Omit 1 tab before 8 pm to 10 pm on Fridays.",
    "Take 5 mL at 9 pm. Withhold 5 mL before 8 pm to 10 pm on Fridays.",
    "Take 200 mg at 9 pm. Withhold 200 mg before 8 pm to 10 pm on Fridays.",
    "Take 1 drop at 9 pm. Withhold 1 drop before 8 pm to 10 pm on Fridays."
  ])("matches a medication withholding head to its measured dose and weekday in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      const amount = row.amounts?.[0].quantity;
      expect(amount?.unit).toBeDefined();
      expect(row.conditionTarget).toMatchObject({
        dose: { value: amount!.value, unit: amount!.unit }, excludedWeekdays: ["fri"],
        incompleteClockWindow: true, allocationUnresolved: true
      });
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "en" })).toContain("Friday");
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "th" })).toContain("ศุกร์");
      expect(nextDueDoses(order, { ...query, limit: 1 })).toEqual(["2027-01-04T21:00:00+00:00"]);
      const friday = { ...query, from: "2027-01-08T00:00:00Z", limit: 1 };
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, friday)).toThrowError(error);
      expect(() => nextDueDosesDetailed(order, friday)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
    }
  });

  it.each([
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ แล้วรับประทาน 2 เม็ดตอนเที่ยง",
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ แล้วรับประทาน 2 เม็ด ตอนเที่ยง",
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ แล้วรับประทาน 1 เม็ดตอนเที่ยง",
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ แล้วรับประทาน 1 เม็ด ตอนเที่ยง",
    "Take 1 tablet at 9 pm. Withhold 1 tab before 8 pm to 10 pm on Friday, then take 2 tablets at noon.",
    "Take 1 tablet at 9 pm. Withhold 1 tab before 8 pm to 10 pm on Friday, then take 1 tablet at noon."
  ])("keeps a bound withdrawal before a new explicit noon dose in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      expect(rows[0].conditionTarget).toMatchObject({
        dose: { value: 1, unit: "tab" }, excludedWeekdays: ["fri"],
        incompleteClockWindow: true, allocationUnresolved: true
      });
      expect(rows[1].conditionTarget).toBeUndefined();
      expect(rows[1].schedule?.recurrence?.anchors).toEqual(["NOON"]);
      expect(rows[1].amounts?.[0].quantity?.unit).toBe("tab");
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "en" })).toContain("at noon");
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "th" })).toContain("เที่ยง");
    }
  });

  it.each([
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 2 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์",
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 แคปซูล ก่อน 20:00 ถึง 22:00 วันศุกร์",
    "รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 มล. ก่อน 20:00 ถึง 22:00 วันศุกร์",
    "Take 1 tablet at 9 pm. Hold 1 tab before 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Withhold 2 tabs before 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Withhold 1 mL before 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Withhold 1 bottle before 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Hold the bottle with both hands.",
    "Take 1 tablet at 9 pm. Hold 1 puff for ten seconds."
  ])("keeps physical retention and unmatched withholding separate in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.conditionTarget).toBeUndefined();
      expect(row.schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(7);
    }
  });

  it.each([
    "Take 1 tablet 8 pm-10 pm.",
    "Take 1 tablet 8pm-10pm.",
    "Take 1 tablet 8 pm-10pm.",
    "Take 1 tablet 8pm-10 pm.",
    "Take 1 tablet 8 pm–10 pm.",
    "Take 1 tablet 8 pm—10 pm.",
    "Take 1 tablet 8 p.m.-10 p.m..",
    "Take 1 tablet 20:00-22:00.",
    "Take 1 tablet 8 pm-2 am.",
    "Take 1 tablet at 8 pm-10 pm.",
    "รับประทาน 1 เม็ด 20:00-22:00",
    "รับประทาน 1 เม็ด เวลา 20:00–22:00",
    "Take 1 tablet 8 pm to 10 pm.",
    "Take 1 tablet 8 pm to 2 am.",
    "Take 1 tablet 20:00 to 22:00.",
    "รับประทาน 1 เม็ด 20:00 ถึง 22:00",
    "รับประทาน 1 เม็ด ๒๐:๐๐ ถึง ๒๒:๐๐"
  ])("requires an actual cadence within %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(rows[0].schedule?.recurrence?.clockWindow).toEqual({
        start: "20:00:00", end: source.includes("2 am") ? "02:00:00" : "22:00:00", endInclusive: true
      });
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each([
    "Take 8 pm to 10.",
    "Take 8 pm-10.",
    "Take 8 to 10 pm.",
    "Take 8-10 pm.",
    "Take 8 pm to 10 pm.",
    "8 pm to 10 pm.",
    "Rinse 8 pm to 10 pm.",
    "รับประทานยา 20:00 ถึง 22:00",
    "รับประทานยา ๒๐นาฬิกา ถึง ๒๒นาฬิกา"
  ])("does not turn a clock endpoint into a dose in %s", source => {
    for (const order of orders(source)) {
      const stages = importCanonicalCourse(order).stages;
      for (const stage of stages) for (const row of stage.administrations)
        expect(row.amounts?.length ?? 0).toBe(0);
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it.each([
    "Take 1 tablet 8 pm-2 daily at 10 pm.",
    "Take 1 tablet 8 pm-2 tablets at 10 pm.",
    "Take 1 tablet 8 pm-2 at 10 pm.",
    "Take 1 tablet 8 pm to 2 tablets at 10 pm.",
    "Take 1 tablet 8 pm, 2 at 10 pm.",
    "Take 1 tablet 8 pm to 2 at 10 pm.",
    "รับประทาน 1 เม็ด 20:00 ถึง 2 เม็ด เวลา 22:00"
  ])("keeps two separately timed doses in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["20:00:00"], ["22:00:00"]]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 21, unit: "tab" });
    }
  });

  it("keeps the authored relative point outside the second custom-unit dose's clock", () => {
    for (const order of orders("Take 1 zunit before 8 pm to 2 zunits at 10 pm.", {
      unitMap: { zunit: "tab", zunits: "tab" }
    })) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
        { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
      ]);
      expect(rows[0].syntax?.instructionGraph?.actions?.[0].args).toContainEqual(expect.objectContaining({
        role: "time", relation: "before", normalized: "20:00:00"
      }));
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(rows[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
      expect(nextDueDoses(order, { ...query, limit: 1 })).toEqual(["2027-01-04T22:00:00+00:00"]);
    }
  });

  it("counts a stated half-hour cadence through the final clock", () => {
    for (const order of orders("Take 1 tablet every 30 minutes 8 pm to 10 pm.")) {
      expect(nextDueDoses(order, query).slice(0, 6)).toEqual([
        "2027-01-04T20:00:00+00:00", "2027-01-04T20:30:00+00:00", "2027-01-04T21:00:00+00:00",
        "2027-01-04T21:30:00+00:00", "2027-01-04T22:00:00+00:00", "2027-01-05T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 35, unit: "tab" });
    }
  });

  it("keeps a separate incomplete medication interval off the standing calendar", () => {
    for (const order of orders("Take 1 tablet at 8 am and 9 pm. Take 8 pm to 10 pm.")) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[1].amounts?.length ?? 0).toBe(0);
      expect(rows[1].schedule?.recurrence?.clockWindow).toEqual({
        start: "20:00:00", end: "22:00:00", endInclusive: true
      });
      expect(nextDueDoses(order, query).slice(0, 3)).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00", "2027-01-05T08:00:00+00:00"
      ]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Take between 8 pm and 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Take from 8 pm to 10 pm.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. รับประทาน เวลา 20:00 นาฬิกา ถึง 22:00 นาฬิกา",
  ])("keeps an undosed medication window missing its amount after bilingual generation: %s", source => {
    const original = parseSig(source);
    const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    for (const order of [original.meta.canonical.course!, wire(original.fhir), wire(original.fhirNext),
      toFhirR5Dosages(wire(original.fhirNext))]) {
      for (const locale of ["en", "th"]) {
        const text = formatSig(order, "long", { locale, realizationMode: "normalized" });
        const regenerated = parseSig(text, { locale });
        expect(regenerated.meta.leftoverText).toBeUndefined();
        const direct = regenerated.meta.canonical.course!;
        const rows = direct.stages[0].administrations;
        expect(rows).toHaveLength(2);
        expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(rows[1].amounts?.length ?? 0).toBe(0);
        expect(rows[1].schedule?.recurrence?.clockWindow)
          .toEqual({ start: "20:00:00", end: "22:00:00", endInclusive: true });
        expect(nextDueDoses(direct, query).slice(0, 3)).toEqual([
          "2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00", "2027-01-05T08:00:00+00:00"
        ]);
        expect(() => calculateTotalUnits({ ...query, dosage: direct }))
          .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      }
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Call the clinic 8 pm-10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Call the clinic 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Call the clinic between 8 pm and 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Call the clinic from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Call the clinic 8 pm to 10 pm on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Call the clinic 8 pm to 10 pm if dizzy.",
    "Take 1 tablet at 8 am and 9 pm. Call your doctor 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Rinse your mouth 8 pm to 10 pm.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. โทรหาแพทย์ 20:00 ถึง 22:00",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. โทรหาแพทย์ตั้งแต่ 20:00 ถึง 22:00",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. บ้วนปาก 20:00 ถึง 22:00"
  ])("attaches both clock boundaries to the independent instruction in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
      expect(rows[0].schedule?.recurrence?.clockWindow).toBeUndefined();
      const actions = rows[0].syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "time", normalized: "20:00–22:00" }));
      for (const locale of ["en", "th"]) {
        const text = formatSig(order, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(/20:00.+22:00/);
      }
      expect(nextDueDoses(order, query).slice(0, 3)).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00", "2027-01-05T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Call the clinic 8 pm to 10 pm if dizzy.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. โทรหาแพทย์ตั้งแต่ 20:00 ถึง 22:00 หากเวียนศีรษะ"
  ])("keeps the local dizziness predicate only on its authored timed call: %s", source => {
    const check = (order: ReturnType<typeof orders>[number]) => {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const [standing] = rows;
      expect(standing.conditionTarget).toBeUndefined();
      expect(standing.schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
      const instruction = standing.syntax?.instructionGraph;
      expect(instruction?.actions).toHaveLength(1);
      expect(instruction?.actions[0]?.predicate.lemma).toBe("call");
      expect(instruction?.actions[0]?.args).toContainEqual(expect.objectContaining({
        role: "time", normalized: "20:00–22:00"
      }));
      expect(instruction?.relations?.filter(link => link.kind === "if")).toEqual([
        expect.objectContaining({ toActionIndex: 0, condition: expect.objectContaining({
          coding: expect.objectContaining({ code: "404640003" })
        }) })
      ]);
      for (const result of [false, true]) {
        const clinical = { ...query, evaluateCondition: () => result };
        expect(nextDueDoses(order, clinical).slice(0, 3)).toEqual([
          "2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00", "2027-01-05T08:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ ...clinical, dosage: order })).toMatchObject({ totalUnits: 14, unit: "tab" });
      }
    };
    for (const order of orders(source)) {
      check(order);
      for (const locale of ["en", "th"] as const) {
        const generated = formatSig(order, "long", { realizationMode: "normalized", locale });
        const fresh = parseSig(generated, { locale });
        expect(fresh.meta.leftoverText).toBeFalsy();
        check(fresh.meta.canonical.course!);
      }
    }
  });

  it("retains the declared unit beside a compact clock", () => {
    const p = parseSig("Take 1 tablet 8 pm-2 zunit at 10 pm.", { unitMap: { zunit: "tab" } });
    const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["20:00:00"], ["22:00:00"]]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 21, unit: "tab" });
    }
  });

  it("retains an unconditional restriction on the compact interval", () => {
    for (const order of orders("Take 1 tablet at 8 am and 9 pm. Do not take 8 pm-10 pm.")) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].conditionTarget).toMatchObject({ timeOfDay: ["21:00:00"], allocationUnresolved: true });
      for (const read of [() => nextDueDoses(order, query), () => calculateTotalUnits({ ...query, dosage: order })])
        expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });

  it("withholds only the Friday evening slot for a compact interval", () => {
    for (const order of orders("Take 1 tablet at 8 am and 9 pm. Hold 8 pm-10 pm on Friday.")) {
      const due = nextDueDoses(order, query);
      expect(due).toContain("2027-01-08T08:00:00+00:00");
      expect(due).not.toContain("2027-01-08T21:00:00+00:00");
      expect(due).toContain("2027-01-09T21:00:00+00:00");
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 13, unit: "tab" });
    }
  });

  it.each([
    "Take 1 tablet 8 pm-10.",
    "Take 1 tablet 8 pm-2 daily.",
    "Take 1 tablet 8 pm - 10.",
    "Take 1 tablet every 30 minutes 8 pm to 10.",
    "Take 1 tablet every 30 minutes 8 pm-10.",
    "รับประทาน 1 เม็ด 8 pm ถึง 10",
    "รับประทาน 1 เม็ด เวลา 8 pm-10",
    "Take 1 tablet 8 to 10 pm.",
    "Take 1 tablet 8-10 pm.",
    "Take 1 tablet 8-10pm.",
    "Take 1 tablet from 8 to 10 pm.",
    "Take 1 tablet between 8 and 10 pm.",
    "Take 1 tablet every 30 minutes 8-10 pm.",
    "Take 1 tablet every 30 minutes 8 to 10 pm.",
    "รับประทาน 1 เม็ด 8 ถึง 10 pm",
    "รับประทาน 1 เม็ด เวลา 8-10 pm",
  ])("retains the amount without copying an absent meridiem in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(rows[0].schedule?.recurrence?.clockWindow).toBeUndefined();
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  function pending(order: ReturnType<typeof orders>[number]) {
    const rows = importCanonicalCourse(order).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(rows[0].conditionTarget).toMatchObject({ allocationUnresolved: true, incompleteClockWindow: true });
    expect(rows[0].conditionTarget?.timeOfDay).toBeUndefined();
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(order, query)).toThrowError(error);
    expect(() => nextDueDosesDetailed(order, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
    return rows[0];
  }

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take 8 to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold 8 to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Do not take between 8 and 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Do not take 8-10 pm.",
  ])("leaves the unallocated withholding interval unresolved in %s", source => {
    for (const order of orders(source)) {
      expect(pending(order).conditionTarget?.excludedWeekdays).toBeUndefined();
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "en" })).toContain("10 pm");
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Hold 8 pm-10 on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Skip the 8 pm to 10 dose on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Skip your 8 pm to 10 dose on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Skip the 8 pm-10 dose on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Hold 8-10 pm on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Skip the 8 to 10 pm dose on Friday.",
  ])("keeps the weekday without converting the whole day to a hold in %s", source => {
    for (const order of orders(source)) {
      expect(pending(order).conditionTarget?.excludedWeekdays).toEqual(["fri"]);
      const friday = { ...query, from: "2027-01-08T00:00:00Z", limit: 1 };
      expect(() => nextDueDoses(order, friday))
        .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });

  it("keeps legacy allocation references independent of incomplete clocks", () => {
    const url = CONDITION_ALLOCATION_UNRESOLVED_EXTENSION_URL;
    expect(conditionAllocationTargetFromExtension({ url, valueBoolean: true }))
      .toEqual({ allocationUnresolved: true });
    const prior = { allocationUnresolved: true as const, timeOfDay: ["21:00:00"] };
    const original = buildConditionAllocationUnresolvedExtension(prior);
    expect(conditionAllocationTargetFromExtension(original)).toEqual(prior);
    expect(JSON.stringify(original)).not.toContain("incompleteClockWindow");
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take 8 pm to 10.",
    "Take 1 tablet at 8 am and 9 pm. Hold 8 pm to 10.",
    "Take 1 tablet at 8 am and 9 pm. Do not take between 8 pm and 10.",
    "Take 1 tablet at 8 am and 9 pm. Do not take 8 pm-10.",
    "Take 1 tablet at 8 am and 9 pm. Do not take the 8 pm to 10 dose.",
    "Take 1 tablet at 8 am and 9 pm. Hold the 8 pm to 10 dose.",
    "Take 1 tablet at 8 am and 9 pm. Do not take your 8pm-10 dose.",
  ])("does not detach the last hour from the restriction in %s", source => {
    for (const order of orders(source)) {
      expect(pending(order).conditionTarget?.excludedWeekdays).toBeUndefined();
      const label = formatSig(order, "long", { realizationMode: "normalized", locale: "en" });
      expect(label).toContain(source.split(". ")[1]);
      expect(label).not.toContain("10 tablets");
    }
  });

  it("preserves a separately timed next order after the unqualified hour", () => {
    for (const order of orders("Take 1 tablet 8 pm-2 then take 3 tablets at 10 pm.")) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 3]);
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(rows[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each([
    "Take 1 tablet daily. No alcohol or taking 1 tablet daily at 8 to 10 pm.",
    "Take 1 tablet daily. No alcohol or taking 1 tablet daily at 8 pm to 10.",
    "Take 1 tablet daily. No alcohol or taking 1 tablet daily at 8-10 pm.",
    "Take 1 tablet daily. No alcohol or taking 1 tablet daily at 8 pm-10.",
    "Take 1 tablet at 7 am and 9 pm. No alcohol or taking 1 tablet daily at 8 to 10 pm.",
    "Take 1 tablet at 9 pm. No alcohol or taking 1 tablet daily at 8 pm to 10.",
    "Take 1 tablet daily. No alcohol or taking 1 tablet daily at 8 to 10 pm. Call your doctor."
  ])("keeps the incomplete interval on the measured prohibition in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const suffix = source.split("taking 1 tablet daily ")[1].split(".")[0];
      const actions = row.syntax?.instructionGraph?.actions;
      expect(actions?.[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "drink" } });
      expect(actions?.[1]).toMatchObject({
        polarity: "negate", predicate: { lemma: "take" },
        args: [
          { role: "amount", quantity: { value: 1, unit: "tab" } },
          { role: "time", normalized: "QD" },
          { role: "time", text: suffix, authoredPhrase: true }
        ]
      });
      if (source.includes("Call your doctor")) expect(actions?.[2].predicate.lemma).toBe("call");
      if (source.startsWith("Take 1 tablet at 9 pm.")) expect(row.schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      else if (source.startsWith("Take 1 tablet at 7 am")) expect(row.schedule?.recurrence?.clocks)
        .toEqual(["07:00:00", "21:00:00"]);
      else expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(row.conditionTarget).toMatchObject({
        dose: { value: 1, unit: "tab" }, incompleteClockWindow: true, allocationUnresolved: true
      });
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, query)).toThrowError(error);
      expect(() => nextDueDosesDetailed(order, query)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
      for (const locale of ["en", "th"]) expect(formatSig(order, "long", { realizationMode: "normalized", locale }))
        .toContain(suffix);
    }
  });

  it.each([
    "Take 1 tablet daily. No alcohol or taking 1 tablet daily at 8 to 10 pm on Fridays.",
    "Take 1 tablet daily. No alcohol or taking 1 tablet daily on Fridays at 8 to 10 pm."
  ])("retains Friday on the same unresolved restriction in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.conditionTarget).toMatchObject({
        excludedWeekdays: ["fri"], incompleteClockWindow: true, allocationUnresolved: true
      });
      expect(nextDueDoses(order, { ...query, limit: 4 })).toHaveLength(4);
      const friday = { ...query, from: "2027-01-08T00:00:00Z", limit: 1 };
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, friday)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
    }
  });

  it("preserves the positive prescription beside a different restricted amount", () => {
    for (const order of orders("Take 1 tablet daily. No alcohol or taking 2 tablets daily at 8 to 10 pm.")) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.syntax?.instructionGraph?.actions[1]).toMatchObject({
        polarity: "negate", predicate: { lemma: "take" }, args: [
          { role: "amount", quantity: { value: 2, unit: "tab" } }, { role: "time", normalized: "QD" },
          { role: "time", text: "at 8 to 10 pm" }
        ]
      });
      expect(row.conditionTarget).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  });

  it.each([
    "Take 1 tablet before 8 pm to 10 pm.",
    "Take 1 tablet after 8 pm to 10 pm.",
    "Take 1 tablet before 20:00 to 22:00.",
    "Take 1 tablet before 8 pm-10 pm.",
    "Take 1 tablet 30 minutes before 8 pm to 10 pm.",
    "Take 1 tablet 30 minutes after 8 pm to 10 pm.",
    "Take 1 tablet before 8 to 10 pm.",
    "Take 1 tablet after 8 pm to 10.",
    "รับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00",
    "รับประทาน 1 เม็ด ก่อน ๒๐:๐๐ ถึง ๒๒:๐๐",
    "รับประทาน 1 เม็ด ก่อน 8 pm ถึง 10 pm",
    "Take 1 tablet every 30 minutes before 8 pm to 10 pm."
  ])("keeps the full relative interval without a point dose in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(rows[0].schedule?.recurrence?.clockWindow).toBeUndefined();
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      const qualifier = source.replace(/^(?:Take 1 tablet (?:every 30 minutes )?|รับประทาน 1 เม็ด )/, "").replace(/\.$/, "");
      for (const locale of ["en", "th"]) expect(formatSig(order, "long", { realizationMode: "normalized", locale })
        .toLowerCase()).toContain(qualifier);
    }
  });

  it.each([
    "Do not take 1 tablet after 8 pm to 10 pm.",
    "Call before 8 pm to 10 pm."
  ])("does not execute a warning or a call at the final hour in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      const action = rows[0].syntax?.instructionGraph?.actions[0];
      if (source.startsWith("Do not")) {
        expect(action).toMatchObject({ polarity: "negate", predicate: { lemma: "take" } });
        expect(action?.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } }));
      } else expect(action?.predicate.lemma).toBe("call");
      expect(action?.args).toContainEqual(expect.objectContaining({
        role: "time", text: source.startsWith("Do not") ? "after 8 pm to 10 pm" : "before 8 pm to 10 pm"
      }));
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take before 8 pm to 10 pm.",
    "Take 1 tablet at 9 pm. Hold the dose after 8 pm to 10 pm.",
    "Take 1 tablet at 9 pm. No alcohol or taking 1 tablet daily before 8 pm to 10 pm.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet daily before 8 pm to 10 pm.",
    "Take 1 tablet daily. Do not take 1 tablet daily at 8 to 10 pm.",
    "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง เวลา 8 ถึง 10 pm"
  ])("retains the standing order and refuses an unresolved clock restriction in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      if (source.includes("at 9 pm")) expect(row.schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      else expect(row.schedule?.recurrence?.frequency).toBe(1);
      expect(row.conditionTarget).toMatchObject({ incompleteClockWindow: true, allocationUnresolved: true });
      expect(row.conditionTarget?.timeOfDay).toBeUndefined();
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, query)).toThrowError(error);
      expect(() => nextDueDosesDetailed(order, query)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
    }
  });

  it.each(["before", "after"] as const)("keeps a selected %s Clock reference with its own measured dose", relation => {
    const source = `Take 1 tablet ${relation} 8 pm, 2 tablets at 10 pm.`;
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(rows[0].syntax?.instructionGraph?.actions?.[0].args).toContainEqual(expect.objectContaining({
        role: "time", relation, normalized: "20:00:00"
      }));
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(rows[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
      expect(nextDueDoses(order, { ...query, limit: 1 })).toEqual(["2027-01-04T22:00:00+00:00"]);
    }
  });

  it.each([
    "Take 1 tablet before 8 pm to 2 tablets at 10 pm.",
    "Take 1 tablet after 8 pm, 2 tablets at 10 pm."
  ])("retains the explicit second quantity and its own clock in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(rows[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet after 8 pm to 10 pm.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet at 8 to 10 pm.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet at 8 pm to 10.",
    "Take 1 tablet at 9 pm. Hold 1 tablet before 8 pm to 10 pm.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet after 8 pm to 10 pm. Call your doctor.",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด เวลา 8 ถึง 10 pm"
  ])("binds an unresolved time without requiring a second recurrence in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      expect(row.conditionTarget).toMatchObject({
        dose: { value: 1, unit: "tab" }, allocationUnresolved: true, incompleteClockWindow: true
      });
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, query)).toThrowError(error);
      expect(() => nextDueDosesDetailed(order, query)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet daily before 8 pm to 10 pm if dizzy.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet daily at 8 to 10 pm if dizzy.",
    "Take 1 tablet at 9 pm. No alcohol or taking 1 tablet daily before 8 pm to 10 pm if dizzy.",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด วันละครั้ง ก่อน 20:00 ถึง 22:00 ถ้าเวียนศีรษะ"
  ])("requires a decision on the clock interval only while the warning applies in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      expect(row.conditionTarget).toMatchObject({
        condition: { kind: "not", condition: { kind: "state" } },
        dose: { value: 1, unit: "tab" }, incompleteClockWindow: true, allocationUnresolved: true
      });
      const options = (dizzy: boolean) => ({ ...query, limit: 1,
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy, "เวียนศีรษะ": dizzy })
      });
      expect(nextDueDoses(order, options(false))).toEqual(["2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...options(false), dosage: order }).totalUnits).toBe(7);
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, options(true))).toThrowError(error);
      expect(() => nextDueDosesDetailed(order, options(true))).toThrowError(error);
      expect(() => calculateTotalUnits({ ...options(true), dosage: order })).toThrowError(error);
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 2 tablets before 8 pm to 10 pm.",
    "Take 1 tablet at 9 pm. Do not take 2 tablets daily before 8 pm to 10 pm."
  ])("leaves a different measured prohibition off the standing dose in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.amounts?.[0]?.quantity?.value).toBe(1);
      expect(row.conditionTarget).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(7);
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "en" }))
        .toContain("Do not take 2 tablets");
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet after 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm Fridays.",
    "Take 1 tablet at 9 pm. Hold 1 tablet after 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet at 8 to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet at 8 pm to 10 on Fridays.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet on Fridays before 8 pm to 10 pm.",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด เวลา 8 ถึง 10 pm วันศุกร์"
  ])("keeps a measured unresolved interval on its stated weekday in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      expect(rows[0].conditionTarget).toMatchObject({
        dose: { value: 1, unit: "tab" }, incompleteClockWindow: true,
        excludedWeekdays: ["fri"], allocationUnresolved: true
      });
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "en" })).toContain("Friday");
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "th" })).toContain("ศุกร์");
      expect(nextDueDoses(order, { ...query, limit: 1 })).toEqual(["2027-01-04T21:00:00+00:00"]);
      const friday = { ...query, from: "2027-01-08T00:00:00Z", limit: 1 };
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, friday)).toThrowError(error);
      expect(() => nextDueDosesDetailed(order, friday)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet after 8 pm to 10 pm on Mondays and Fridays."
  ])("keeps coordinated days on a single measured restriction in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.conditionTarget?.excludedWeekdays?.slice().sort()).toEqual(["fri", "mon"]);
      expect(row.conditionTarget?.members).toBeUndefined();
      expect(row.conditionTarget?.incompleteClockWindow).toBe(true);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(
        expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm for 2 days.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet after 8 pm to 10 pm for 2 weeks.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet after 8 pm to 10 pm for 2 hours.",
    "Take 1 tablet at 9 pm. Hold 1 tablet after 8 pm to 10 pm for 2 days.",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 เป็นเวลา 2 วัน"
  ])("retains both the duration and the unresolved clock restriction in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      expect(rows[0].conditionTarget).toMatchObject({
        dose: { value: 1, unit: "tab" }, durationBounded: true,
        incompleteClockWindow: true, allocationUnresolved: true
      });
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, query)).toThrowError(error);
      expect(() => nextDueDosesDetailed(order, query)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 2 tablets after 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Do not take 1 capsule after 8 pm to 10 pm on Fridays.",
    "Take 1 tablet at 9 pm. Do not take 2 tablets before 8 pm to 10 pm for 2 days.",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 2 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์"
  ])("does not apply a bounded warning for a different amount or form in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.conditionTarget).toBeUndefined();
      expect(row.schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(7);
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "th" })).toContain("ห้าม");
    }
  });

  const unresolvedSharedFriday = "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or take 2 tablets at noon on Mondays.";
  const unallocatedSignedChoice = (source: string, order: ReturnType<typeof orders>[number]) => {
    const check = (wire: ReturnType<typeof orders>[number]) => {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1]);
      const [row] = rows, graph = row.syntax?.instructionGraph;
      expect(row.schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
      expect(row.conditionTarget).toMatchObject({
        dose: { value: 1, unit: "tab" }, incompleteClockWindow: true,
        allocationUnresolved: true, excludedWeekdays: ["fri"]
      });
      expect(graph?.actions.map(action => action.polarity)).toEqual(["negate", "negate"]);
      expect(graph?.actions[1]?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: { value: 2, unit: "tab" } }),
        expect.objectContaining({ role: "time", normalized: "mon" })
      ]));
      expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      expect(nextDueDoses(wire, { ...query, limit: 1 })).toEqual(["2027-01-04T21:00:00+00:00"]);
      const friday = { ...query, from: "2027-01-08T00:00:00Z", limit: 1 };
      const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDosesDetailed(wire, friday)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ ...query, dosage: wire })).toThrowError(unresolved);
    };
    check(order);
    const warning = source.slice(source.indexOf(". ") + 2).replace(/\.$/u, "").replace(/หรือ\s*/u, "หรือ ");
    for (const locale of ["en", "th"] as const) {
      const generated = formatSig(order, "long", { realizationMode: "normalized", locale });
      // The unresolved window's original wording remains visible. Replacing
      // OR with a pair of independently translated sentences loses review.
      expect(generated).toContain(warning);
      const fresh = parseSig(generated, { locale });
      expect(fresh.meta.leftoverText).toBeFalsy();
      check(fresh.meta.canonical.course!);
    }
  };

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or take 2 tablets at noon.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or do not take 2 tablets at noon.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet after 8 pm to 10 pm on Fridays or take 2 tablets at noon.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or take 2 tablets daily.",
    unresolvedSharedFriday,
    "Do not take 1 tablet before 8 pm to 10 pm on Fridays or take 2 tablets at noon.",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ หรือรับประทาน 2 เม็ด ตอนเที่ยง"
  ])("keeps an explicit disjoined second dose under the same prohibition in %s", source => {
    for (const order of orders(source)) {
      if (source === unresolvedSharedFriday) {
        unallocatedSignedChoice(source, order);
        continue;
      }
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows.flatMap(row => row.amounts ?? []).some(amount => amount.quantity?.value === 2)).toBe(false);
      const en = formatSig(order, "long", { realizationMode: "normalized", locale: "en" });
      const th = formatSig(order, "long", { realizationMode: "normalized", locale: "th" });
      expect(en).toMatch(/do not take 2 tablets/i);
      expect(en).toContain("Friday");
      expect(th).toContain("ห้ามรับประทาน 2 เม็ด");
      expect(th).toContain("ศุกร์");
    }
  });

  it.each([
    ["Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or do not take 2 tablets at noon.", 1],
    ["Take 5 tablets at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or do not take 2 tablets at noon.", 5],
    ["รับประทาน 1 เม็ด เวลา 21:00. ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ หรือห้ามรับประทาน 2 เม็ด ตอนเที่ยง", 1]
  ] as const)("keeps both explicitly signed clock alternatives on their original recipients: %s", (source, amount) => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([amount]);
      const row = rows[0], graph = row.syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(2);
      expect(graph.actions).toMatchObject([{ polarity: "negate" }, { polarity: "negate" }]);
      expect(graph.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } }),
        expect.objectContaining({ role: "time", normalized: "fri" })
      ]));
      expect(graph.actions[1].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: { value: 2, unit: "tab" } }),
        expect.objectContaining({ role: "time", conceptId: "noon" })
      ]));
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "disjunction",
        actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1, explicitRight: true } }));
      expect(nextDueDoses(order, { ...query, limit: 1 })).toEqual(["2027-01-04T21:00:00+00:00"]);
      const friday = { ...query, from: "2027-01-08T00:00:00Z", limit: 1 };
      if (amount === 1) {
        expect(row.conditionTarget).toMatchObject({
          dose: { value: 1, unit: "tab" }, excludedWeekdays: ["fri"],
          incompleteClockWindow: true, allocationUnresolved: true
        });
        const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
        expect(() => nextDueDosesDetailed(order, friday)).toThrowError(error);
        expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
      } else {
        expect(row.conditionTarget).toBeUndefined();
        expect(nextDueDoses(order, friday)).toEqual(["2027-01-08T21:00:00+00:00"]);
        expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(35);
      }
    }
  });

  it("keeps the original Thai signed clock choice reviewable on each wire", () => {
    const source = "รับประทาน 1 เม็ด เวลา 21:00. ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ หรือ รับประทาน 2 เม็ด ตอนเที่ยง ในวันจันทร์.";
    for (const order of orders(source)) unallocatedSignedChoice(source, order);
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday and take 2 tablets at noon.",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ แล้วรับประทาน 2 เม็ด ตอนเที่ยง"
  ])("keeps a separate affirmative noon dose outside the prohibition in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity?.value)).toEqual([1, 2]);
      const en = formatSig(order, "long", { realizationMode: "normalized", locale: "en" });
      const th = formatSig(order, "long", { realizationMode: "normalized", locale: "th" });
      expect(en).toMatch(/take 2 tablets orally at noon/i);
      expect(en).not.toMatch(/do not take 2 tablets/i);
      expect(th).toContain("รับประทานครั้งละ 2 เม็ด");
      expect(th).not.toContain("ห้ามรับประทาน 2 เม็ด");
    }
  });

  it.each([
    "Take 1 tablet at 7 am daily. Do not take 1 tablet between 8 am and 8 pm on Mondays.",
    "Take 1 tablet at 9 pm daily. Do not take 1 tablet between 8 am and 8 pm on Mondays."
  ])("closes a complete disjoint interval without reopening an incomplete target in %s", source => {
    const inputs = orders(source);
    const syntax = importCanonicalCourse(inputs[0]).stages[0].administrations[0].syntax;
    expect(syntax).toMatchObject({ clinicalAdjuncts: { conditionTarget: {
      dose: { value: 1, unit: "tab" }, excludedWeekdays: ["mon"], hasUnconsumedSource: true
    } } });
    expect(syntax).not.toHaveProperty("clinicalAdjuncts.conditionTarget.members");
    expect(syntax).not.toHaveProperty("clinicalAdjuncts.conditionTarget.incompleteClockWindow");
    for (const order of inputs) {
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "en" }))
        .toContain("Do not take 1 tablet between 8 am and 8 pm on Mondays");
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "th" }))
        .toContain("ทุกวันจันทร์ตั้งแต่เวลา 08:00 ถึง 20:00");
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(7);
    }
  });

  it.each([
    "Take 1 tablet at 8 am daily. Do not take 1 tablet between 8 am and 8 pm on Mondays.",
    "Take 1 tablet at 8 pm daily. Do not take 1 tablet between 8 am and 8 pm on Mondays."
  ])("keeps the selected boundary of a complete weekday interval in %s", source => {
    const inputs = orders(source);
    const syntax = importCanonicalCourse(inputs[0]).stages[0].administrations[0].syntax;
    expect(syntax).toMatchObject({ clinicalAdjuncts: { conditionTarget: {
      dose: { value: 1, unit: "tab" }, excludedWeekdays: ["mon"], timeOfDay: [expect.stringMatching(/^(08|20):00:00$/)]
    } } });
    expect(syntax).not.toHaveProperty("clinicalAdjuncts.conditionTarget.members");
    expect(syntax).not.toHaveProperty("clinicalAdjuncts.conditionTarget.incompleteClockWindow");
    for (const order of inputs) {
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "en" }))
        .toContain("Do not take 1 tablet between 8 am and 8 pm on Mondays");
      expect(formatSig(order, "long", { realizationMode: "normalized", locale: "th" }))
        .toContain("ทุกวันจันทร์ตั้งแต่เวลา 08:00 ถึง 20:00");
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(6);
    }
  });
  it.each([
    "Do not take 1 tablet before 8 pm to 10 pm on Friday or take 2 tablets if dizzy.",
    "Do not crush or take 2 tablets if dizzy.",
    "Do not take 1 tablet or take 2 tablets if dizzy.",
    "Do not press patch on skin 10 seconds or take 2 tablets if dizzy.",
    "Do not crush or take 2 tablets if needed.",
    "Do not crush or take 2 tablets if SBP < 90.",
    "ห้ามบดหรือรับประทาน 2 เม็ด ถ้าเวียนศีรษะ",
    "ห้ามเคี้ยวหรือกิน 2 เม็ด ถ้าปวด",
    "ห้ามบดหรือรับประทาน 2 เม็ด ถ้ามีไข้",
    "Do not crush or take 2 tablets if dizzy",
    "Do not chew or take 2 tablets if pain"
  ])("keeps both prohibited actions under their trailing condition in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).toBeUndefined();
      expect(rows[0].amounts).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions).toMatchObject([
        { polarity: "negate" },
        { polarity: "negate", args: [{ role: "amount", quantity: { value: 2, unit: "tab" } }] }
      ]);
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it.each([
    ["Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or take 2 tablets if dizzy.", true],
    ["Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm or take 2 tablets if dizzy.", false],
    ["รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ หรือรับประทาน 2 เม็ด ถ้าเวียนศีรษะ", true],
    ["รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 หรือรับประทาน 2 เม็ด ถ้าเวียนศีรษะ", false]
  ] as const)("keeps the unallocated interval with the guarded prohibition in %s", (source, fridayOnly) => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.asNeeded).toBeUndefined();
      expect(row.conditionTarget).toMatchObject({
        incompleteClockWindow: true, allocationUnresolved: true,
        members: [{ dose: { value: 1, unit: "tab" }, incompleteClockWindow: true }, { dose: { value: 2, unit: "tab" } }]
      });
      const options = (dizzy: boolean) => ({ ...query, limit: 1,
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy, "เวียนศีรษะ": dizzy })
      });
      expect(nextDueDoses(order, options(false))).toEqual(["2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...options(false), dosage: order }).totalUnits).toBe(7);
      if (fridayOnly) {
        expect(row.conditionTarget?.excludedWeekdays).toEqual(["fri"]);
        expect(row.conditionTarget?.members?.[0]?.excludedWeekdays).toEqual(["fri"]);
        expect(row.conditionTarget?.members?.[1]?.excludedWeekdays).toBeUndefined();
        expect(nextDueDoses(order, options(true))).toEqual(["2027-01-04T21:00:00+00:00"]);
      }
      const effective = fridayOnly ? { ...options(true), from: "2027-01-08T00:00:00Z" } : options(true);
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, effective)).toThrowError(error);
      expect(() => nextDueDosesDetailed(order, effective)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...effective, dosage: order })).toThrowError(error);
    }
  });

  it.each([
    "Take 3 tablets at 9 pm. Do not take 1 tablet before 8 pm to 10 pm or take 2 tablets if dizzy.",
    "Take 3 tablets at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or take 2 tablets if dizzy."
  ])("keeps a different standing quantity outside the conditional list in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.asNeeded).toBeUndefined();
      expect(row.conditionTarget).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(21);
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or take 2 tablets if dizzy. Then take 3 tablets at noon.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or take 2 tablets if dizzy. Take 3 tablets at noon."
  ])("preserves the selected measured recipient before another scheduled action in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.reduce((all, stage) => all.concat(stage.administrations),
        [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
      expect(rows).toHaveLength(2);
      expect(rows[0].conditionTarget?.incompleteClockWindow).toBe(true);
      expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
      expect(rows[1].asNeeded).toBeUndefined();
      expect(rows[1].conditionTarget).toBeUndefined();
    }
  });

  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday and take 2 tablets if dizzy.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday then take 2 tablets if dizzy.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet before 8 pm to 10 pm on Friday or if dizzy, take 2 tablets.",
    "Take 1 tablet at 9 pm. Do not crush and take 2 tablets if dizzy.",
    "Take 1 tablet at 9 pm. Do not drive. Take 2 tablets if dizzy.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet on Friday. Take 2 tablets if dizzy.",
    "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ แล้วรับประทาน 2 เม็ด ถ้าเวียนศีรษะ",
    "Take 1 tablet at 9 pm. Do not crush and take 2 tablets if needed."
  ])("keeps the separate positive as-needed instruction in %s", source => {
    for (const order of orders(source)) {
      const stages = importCanonicalCourse(order).stages;
      const actions = stages[stages.length - 1].administrations, row = actions[actions.length - 1];
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(row.asNeeded).toBe(true);
    }
  });

  it.each([
    "If dizzy, do not crush or take 2 tablets daily.",
    "ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด วันละครั้ง"
  ])("keeps the recurrence on both guarded warnings in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toBeUndefined();
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      expect(graph.actions).toHaveLength(2);
      for (const action of graph.actions) {
        expect(action.polarity).toBe("negate");
        expect(action.args.some(arg => arg.role === "time" && arg.normalized === "QD")).toBe(true);
      }
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it.each([
    "If dizzy, do not crush or take 2 tablets twice daily.",
    "ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด วันละสองครั้ง"
  ])("keeps the recurrence on both guarded warnings in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toBeUndefined();
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      expect(graph.actions).toHaveLength(2);
      for (const action of graph.actions) {
        expect(action.polarity).toBe("negate");
        expect(action.args.some(arg => arg.role === "time" && arg.normalized === "BID")).toBe(true);
      }
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it.each([
    "If dizzy, do not crush or take 2 tablets every 6 hours.",
    "ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด ทุก 6 ชั่วโมง"
  ])("keeps the recurrence on both guarded warnings in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toBeUndefined();
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      expect(graph.actions).toHaveLength(2);
      for (const action of graph.actions) {
        expect(action.polarity).toBe("negate");
        expect(action.args.some(arg => arg.role === "time" && arg.normalized === "Q6H")).toBe(true);
      }
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it.each([
    "If dizzy, do not crush or take 2 tablets daily on Mondays.",
    "ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด วันละครั้ง วันจันทร์"
  ])("keeps the recurrence on both guarded warnings in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toBeUndefined();
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      expect(graph.actions).toHaveLength(2);
      for (const action of graph.actions) {
        expect(action.polarity).toBe("negate");
        expect(action.args.some(arg => arg.role === "time" && arg.normalized === "QD")).toBe(true);
        expect(action.args.some(arg => arg.role === "time" && arg.text === (source.startsWith("If") ? "Mondays" : "วันจันทร์"))).toBe(true);
      }
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it.each([
    "If dizzy, do not crush or take 2 tablets twice daily on Fridays.",
    "ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด วันละสองครั้ง วันศุกร์"
  ])("keeps the recurrence on both guarded warnings in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toBeUndefined();
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      expect(graph.actions).toHaveLength(2);
      for (const action of graph.actions) {
        expect(action.polarity).toBe("negate");
        expect(action.args.some(arg => arg.role === "time" && arg.normalized === "BID")).toBe(true);
        expect(action.args.some(arg => arg.role === "time" && arg.text === (source.startsWith("If") ? "Fridays" : "วันศุกร์"))).toBe(true);
      }
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it("never executes a measured-looking operand of repeated independently signed weekday warnings", () => {
    const source = "ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 20 เม็ด วันละสองครั้ง วันจันทร์. " +
      "ถ้าคลื่นไส้ ห้ามบดหรือรับประทาน 21 เม็ด วันละสองครั้ง วันอังคาร.";
    expect(parseSig(source).meta.leftoverText).toBeUndefined();
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.reduce((all, stage) => all.concat(stage.administrations),
        [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
      expect(rows).toHaveLength(2);
      for (let i = 0; i < rows.length; i++) {
        expect(rows[i].amounts).toBeUndefined();
        expect(rows[i].schedule?.recurrence).toBeUndefined();
        const graph = rows[i].syntax?.instructionGraph;
        expect(graph?.actions).toHaveLength(2);
        for (const action of graph!.actions) {
          expect(action.polarity).toBe("negate");
          expect(action.args.some(arg => arg.normalized === "BID")).toBe(true);
          expect(action.args.some(arg => arg.normalized === (i ? "tue" : "mon"))).toBe(true);
          expect(action.args.some(arg => arg.normalized === (i ? "mon" : "tue"))).toBe(false);
        }
        expect(graph?.actions[1].args.find(arg => arg.quantity)?.quantity?.value).toBe(20 + i);
        expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      }
      const options = { ...query, evaluateCondition: () => true };
      expect(nextDueDoses(order, options)).toEqual([]);
      expect(nextDueDosesDetailed(order, options)).toEqual([]);
      expect(() => calculateTotalUnits({ ...options, dosage: order }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each([
    "If dizzy, do not crush or take 2 tablets twice daily on Fridays. Take 1 tablet at noon.",
    "Take 1 tablet at noon. If dizzy, do not crush or take 2 tablets twice daily on Fridays."
  ])("keeps the unguarded noon schedule separate in %s", source => {
    for (const order of orders(source)) {
      const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { dizzy: false }) };
      expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(7);
      expect(nextDueDoses(order, options)[0]).toBe("2027-01-04T12:00:00+00:00");
    }
  });

  it.each([
    "ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด วันละสองครั้ง วันศุกร์. รับประทาน 1 เม็ด เวลา 12:00.",
    "รับประทาน 1 เม็ด เวลา 12:00. ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด วันละสองครั้ง วันศุกร์.",
    "If dizzy, do not chew or take 2 tablets twice daily on Fridays. Take 1 tablet at noon.",
    "Take 1 tablet at noon. If dizzy, do not chew or take 2 tablets twice daily on Fridays."
  ])("keeps both local warning times off the separate dose in %s", source => {
    for (const order of orders(source)) {
      const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { dizzy: false, เวียนศีรษะ: false }) };
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(2);
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      for (const action of graph.actions) {
        expect(action.polarity).toBe("negate");
        expect(action.args.some(arg => arg.role === "time" && arg.normalized === "BID")).toBe(true);
        expect(action.args.some(arg => arg.role === "time" && arg.normalized === "fri")).toBe(true);
      }
      expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(7);
      expect(nextDueDoses(order, options)[0]).toBe("2027-01-04T12:00:00+00:00");
    }
  });

  it.each([
    "Take 1 tablet at 8 pm. Do not take 1 tablet on Friday or take 2 tablets daily if dizzy.",
    "Take 1 tablet at 8 pm. Do not take 1 tablet on Friday or take 2 tablets if dizzy.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet on Friday or take 2 tablets daily if dizzy.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet on Friday or take 2 tablets if dizzy.",
    "Take 1 tablet at 8 pm. Do not take 1 tablet on Friday or take 2 tablets on Tuesday if dizzy.",
    "Take 1 tablet at 8 pm. Do not take 1 tablet on Friday or take 2 tablets at noon if dizzy.",
    "รับประทาน 1 เม็ด เวลา 20:00 ห้ามรับประทาน 1 เม็ด วันศุกร์ หรือรับประทาน 2 เม็ด ถ้าเวียนศีรษะ",
    "รับประทาน 1 เม็ด เวลา 20:00 ห้ามรับประทาน 1 เม็ด วันศุกร์ หรือรับประทาน 2 เม็ด วันละครั้ง ถ้าเวียนศีรษะ",
    "Take 1 tablet at 20:30 daily. Do not take 1 tablet on Fridays or take 2 tablets on Tuesdays if dizzy.",
    "Do not take 1 tablet on Fridays or take 2 tablets on Tuesdays if dizzy. Take 1 tablet at 20:30 daily.",
    "รับประทาน 1 เม็ด เวลา 20:30 ห้ามรับประทาน 1 เม็ด วันศุกร์ หรือรับประทาน 2 เม็ด วันอังคาร ถ้าเวียนศีรษะ",
    "รับประทาน 1 เม็ด เวลา 20:30 ห้ามรับประทาน 1 เม็ด วันศุกร์ หรือรับประทาน 2 เม็ด วันละครั้ง ถ้าเวียนศีรษะ"
  ])("keeps the weekday and guard on the negative list in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.asNeeded).toBeUndefined();
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = row.syntax!.instructionGraph!;
      expect(graph.actions).toMatchObject([{ polarity: "negate" }, { polarity: "negate" }]);
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
      expect(graph.actions[0].args.some(arg => arg.role === "time" && arg.normalized === "fri")).toBe(true);
      expect(graph.actions[1].args.some(arg => arg.role === "amount" && arg.quantity && "value" in arg.quantity && arg.quantity.value === 2)).toBe(true);
      const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { dizzy: false, "เวียนศีรษะ": false }) };
      expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(7);
    }
  });

  it.each([
    "Do not take 1 tablet on Friday or take 2 tablets daily if dizzy.",
    "Do not take 1 tablet on Friday or take 2 tablets if dizzy.",
    "Do not take 1 tablet on Friday or take 2 tablets daily.",
    "Do not take 1 tablet on Fridays or take 2 tablets daily if dizzy.",
    "Do not take 1 tablet on Fridays or take 2 tablets on Tuesdays if dizzy.",
    "Do not take 1 tablet on Fridays or take 2 tablets at noon if dizzy."
  ])("keeps the prohibition free of treatment alternatives in %s", source => {
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule).toBeUndefined();
      expect(rows[0].amounts).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions).toMatchObject([{ polarity: "negate" }, { polarity: "negate" }]);
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it.each([
    "Take 1 tablet at 8 pm. Do not take 1 tablet on Friday or take 2 tablets daily.",
    "Take 1 tablet at 8 pm. Do not take 1 tablet on Friday or take 2 tablets.",
    "Take 1 tablet at 20:30 daily. Do not take 1 tablet on Fridays or take 2 tablets.",
    "Take 1 tablet at 20:30 daily. Do not take 1 tablet on Fridays or take 2 tablets daily.",
    "Take 1 tablet at 20:30 daily. Do not take 1 tablet on Fridays or take 2 tablets on Tuesdays.",
    "Do not take 1 tablet on Fridays or take 2 tablets. Take 1 tablet at 20:30 daily.",
    "Do not take 1 tablet on Fridays or take 2 tablets daily. Take 1 tablet at 20:30 daily.",
    "Do not take 1 tablet on Fridays or take 2 tablets on Tuesdays. Take 1 tablet at 20:30 daily.",
    "รับประทาน 1 เม็ด เวลา 20:30 ห้ามรับประทาน 1 เม็ด วันศุกร์ หรือรับประทาน 2 เม็ด"
  ])("applies the first weekday only to its matching dose in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].syntax!.instructionGraph!.actions).toMatchObject([
        { polarity: "negate" }, { polarity: "negate" }
      ]);
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(6);
      expect(nextDueDoses(order, query).some(time => time.startsWith("2027-01-08T"))).toBe(false);
    }
  });

  it.each([
    "Take 1 tablet at 20:30 daily. Do not take 1 tablet on Fridays and take 2 tablets daily.",
    "Take 1 tablet at 20:30 daily. Do not take 1 tablet on Fridays. Take 2 tablets daily."
  ])("keeps an independently commanded daily dose in %s", source => {
    for (const order of orders(source)) {
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(20);
    }
  });


  it.each([
    "Take 1 tablet at 9 pm. Do not take 1 tablet between 8 pm and 10 pm on Friday or take 2 tablets if dizzy.",
    "Take 1 tablet at 9 pm. Do not take 1 tablet at 9 pm on Friday or take 2 tablets if dizzy.",
    "Take 1 tablet at 9 pm. If dizzy, do not take 1 tablet between 8 pm and 10 pm on Friday or take 2 tablets."
  ])("requires explicit clearance for the shared measured warning in %s", source => {
    for (const order of orders(source)) {
      const row = importCanonicalCourse(order).stages[0].administrations[0];
      expect(row.conditionTarget).toMatchObject({
        condition: { kind: "not" }, allocationUnresolved: true,
        members: [{ dose: { value: 1 }, excludedWeekdays: ["fri"] }, { dose: { value: 2 } }]
      });
      const slots = [4, 5, 6, 7, 8, 9, 10].map(day =>
        `2027-01-${day < 10 ? "0" : ""}${day}T21:00:00+00:00`);
      const seen: string[] = [];
      type Condition = Parameters<typeof evaluateMedicationCondition>[0];
      const options = { ...query, limit: 5, evaluateCondition(condition: Condition, at: string) {
        expect(condition).toEqual(row.conditionTarget?.condition);
        seen.push(at);
        return evaluateMedicationCondition(condition, { dizzy: false });
      } };
      expect(nextDueDoses(order, options)).toEqual(slots.slice(0, 5));
      expect(nextDueDosesDetailed(order, options).map(dose => dose.time)).toEqual(slots.slice(0, 5));
      expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(7);
      expect(seen).toEqual([...slots.slice(0, 5), ...slots.slice(0, 5), ...slots]);
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      for (const evaluateCondition of [
        undefined, () => false, () => undefined, (_: Condition, at: string) => at !== slots[4]
      ]) {
        const guarded = { ...query, limit: 5, evaluateCondition };
        expect(() => nextDueDoses(order, guarded)).toThrowError(error);
        expect(() => nextDueDosesDetailed(order, guarded)).toThrowError(error);
        expect(() => calculateTotalUnits({ ...guarded, dosage: order })).toThrowError(error);
      }
      const abort = new Error("condition evaluation stopped");
      expect(() => nextDueDoses(order, { ...query, evaluateCondition() { throw abort; } })).toThrow(abort);
    }
  });
});

it.each([
  ["Take 3 tablets daily.", "between 8 am and 10 am", 3, 21],
  ["Take 1 tablet at 9 pm.", "between 8 am and 10 am", 1, 7],
  ["Take 1 tablet daily.", "at 8 to 10 pm", 1, undefined]
] as const)("allocates the signed window only to its measured peer: %s %s", (standing, interval, dose, total) => {
  const result = parseSig(standing + " No water or taking 1 tablet daily " + interval + ".");
  expect(result.meta.leftoverText).toBeUndefined();
  for (const output of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(output));
    const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const row = members[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: dose, unit: "tab" });
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(2);
    expect(graph.actions[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "drink" },
      args: [{ role: "substance", normalized: "water" }] });
    expect(graph.actions[1]).toMatchObject({ polarity: "negate", predicate: { lemma: "take" }, args: [
      { role: "amount", quantity: { value: 1, unit: "tab" } }, { role: "time", normalized: "QD" },
      { role: "time", text: interval }
    ] });
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }));
    if (total === undefined) {
      expect(row.conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" },
        incompleteClockWindow: true, allocationUnresolved: true });
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(wire, query)).toThrowError(error);
      expect(() => calculateTotalUnits({ ...query, dosage: wire })).toThrowError(error);
    } else {
      expect(row.conditionTarget).toBeUndefined();
      expect(nextDueDoses(wire, { ...query, limit: 2 })).toHaveLength(2);
      expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(total);
    }
  }
});


describe("shared measured warning ownership across independent programs", () => {
  it.each([
    [2, "รับประทาน 2 เม็ด เวลา 20:00 ห้ามรับประทาน 2 เม็ด ก่อน 19:00 ถึง 21:00 หรือรับประทาน 20 เม็ด ถ้ามีไข้", 21, undefined],
    [1, "รับประทาน 1 เม็ด เวลา 20:00 ห้ามรับประทาน 1 เม็ด ก่อน 19:00 ถึง 21:00 หรือรับประทาน 20 เม็ด ถ้ามีไข้", 14, undefined],
    [3, "รับประทาน 3 เม็ด เวลา 20:00 ห้ามรับประทาน 3 เม็ด ก่อน 19:00 ถึง 21:00 วันศุกร์ หรือรับประทาน 20 เม็ด ถ้ามีไข้", 28, "fri"]
  ] as const)("retains separately signed incomplete Clock programs even when the measured amounts are %s", (amount, second, total, day) => {
    const source = "รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 หรือรับประทาน 19 เม็ด ถ้าเวียนศีรษะ. " + second;
    expect(parseSig(source).meta.leftoverText).toBeUndefined();
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.reduce((all, stage) => all.concat(stage.administrations),
        [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, amount]);
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["21:00:00"], ["20:00:00"]]);
      for (let i = 0; i < rows.length; i++) {
        const value = i ? amount : 1, alternate = i ? 20 : 19;
        expect(rows[i].conditionTarget).toMatchObject({ condition: { kind: "not" }, incompleteClockWindow: true,
          allocationUnresolved: true, members: [{ dose: { value }, incompleteClockWindow: true }, { dose: { value: alternate } }] });
        const actions = rows[i].syntax?.instructionGraph?.actions;
        expect(actions?.map(action => [action.polarity, action.args.find(arg => arg.quantity)?.quantity?.value]))
          .toEqual([["negate", value], ["negate", alternate]]);
        expect(actions?.[0].args.find(arg => arg.normalized === "fri")?.normalized).toBe(i ? day : undefined);
        expect(actions?.[1].args.some(arg => arg.normalized === "fri")).toBe(false);
      }
      const options = { ...query, limit: 2, dosage: order };
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => calculateTotalUnits(options)).toThrow(error);
      expect(nextDueDoses(order, { ...options, evaluateCondition: () => true }))
        .toEqual(["2027-01-04T20:00:00+00:00", "2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...options, evaluateCondition: () => true }).totalUnits).toBe(total);
      expect(() => calculateTotalUnits({ ...options, evaluateCondition: condition =>
        evaluateMedicationCondition(condition, { "เวียนศีรษะ": false, "มีไข้": true, "ไข้": true }) })).toThrow(error);
    }
  });


  const warning = "Do not take 1 tablet at 9 pm on Friday or take 2 tablets if dizzy.";
  it.each(["7 tablets", "7 capsules"])("retains the warning without gating a distinct standing %s", amount => {
    for (const order of orders("Take " + amount + " at 9 pm. " + warning)) {
      const [row] = importCanonicalCourse(order).stages[0].administrations;
      expect(row.amounts?.[0].quantity?.value).toBe(7);
      expect(row.conditionTarget).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.polarity, action.args.find(arg => arg.quantity)?.quantity?.value]))
        .toEqual([["negate", 1], ["negate", 2]]);
      const check = { ...query, evaluateCondition: () => { throw new Error("unrelated medication"); } };
      expect(nextDueDoses(order, check)).toHaveLength(16);
      expect(calculateTotalUnits({ dosage: order, ...check }).totalUnits).toBe(49);
    }
  });

  it.each([["Then take 3 tablets at noon.", 3], ["Take 3 tablets at noon.", 3], ["Then take 1 tablet at noon.", 1]] as const)
    ("keeps the prior shared warning off %s", (following, amount) => {
      for (const order of orders("Take 1 tablet at 9 pm. " + warning + " " + following)) {
        const rows = importCanonicalCourse(order).stages.reduce((all, stage) => all.concat(stage.administrations),
          [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
        expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, amount]);
        expect(rows[0].conditionTarget).toMatchObject({
          allocationUnresolved: true, condition: { kind: "not" },
          members: [{ dose: { value: 1 }, timeOfDay: ["21:00:00"], excludedWeekdays: ["fri"] }, { dose: { value: 2 } }]
        });
        expect(rows[0].syntax?.instructionGraph?.actions.map(action => action.polarity)).toEqual(["negate", "negate"]);
        expect(rows[1].conditionTarget).toBeUndefined();
        expect(rows[1].syntax?.instructionGraph?.actions.some(action => action.polarity === "negate") ?? false).toBe(false);
      }
    });

  it.each([
    "Take 1 tablet at 9 pm. " + warning + " Take 3 tablets at 7 am. If fever, do not take 3 tablets between 6 am and 8 am on Tuesday or take 4 tablets.",
    "รับประทาน 1 เม็ด เวลา 21:00. ห้ามรับประทาน 1 เม็ด เวลา 21:00 ในวันศุกร์ หรือรับประทาน 2 เม็ด ถ้าเวียนศีรษะ. " +
      "รับประทาน 3 เม็ด เวลา 07:00. ห้ามรับประทาน 3 เม็ด ระหว่าง 06:00 ถึง 08:00 ในวันอังคาร หรือรับประทาน 4 เม็ด ถ้ามีไข้."
  ])("retains two independent recipients of separate shared measured warnings: %s", source => {
    expect(parseSig(source).meta.leftoverText).toBeUndefined();
    for (const order of orders(source)) {
      const rows = importCanonicalCourse(order).stages.reduce((all, stage) => all.concat(stage.administrations),
        [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 3]);
      expect(rows[0].conditionTarget).toMatchObject({ condition: { kind: "not" }, allocationUnresolved: true,
        members: [{ dose: { value: 1 }, timeOfDay: ["21:00:00"], excludedWeekdays: ["fri"] }, { dose: { value: 2 } }] });
      expect(rows[1].conditionTarget).toMatchObject({ condition: { kind: "not" }, allocationUnresolved: true,
        members: [{ dose: { value: 3 }, clockWindow: { start: "06:00:00", end: "08:00:00" }, excludedWeekdays: ["tue"] },
          { dose: { value: 4 } }] });
      for (const row of rows)
        expect(row.syntax?.instructionGraph?.actions.map(action => action.polarity)).toEqual(["negate", "negate"]);
      expect(() => calculateTotalUnits({ dosage: order, ...query }))
        .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      expect(calculateTotalUnits({ dosage: order, ...query, evaluateCondition: () => true }).totalUnits).toBe(28);
    }
  });
});

it.each([
  ["en", "Take 1 tablet at 21:00. Hold 1 puff for ten seconds. Take 2 tablets at 19:00. Hold 2 puffs for twenty seconds."],
  ["th", "รับประทาน 1 เม็ด เวลา 21:00. กลั้น 1 พัฟ 10 วินาที. รับประทาน 2 เม็ด เวลา 19:00. กลั้น 2 พัฟ 20 วินาที."]
] as const)("keeps each physical retention next to its own measured clock (%s)", (locale, source) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhirNext))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["21:00:00"], ["19:00:00"]]);
    for (const [i, row] of rows.entries()) {
      expect(row.conditionTarget).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { semanticClass: "retain" }, args: [
          { role: "object" }, { role: "duration", quantity: { value: (i + 1) * 10, unit: "s" } }
        ] }
      ]);
    }
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2027-01-04T19:00:00+00:00", "2027-01-04T21:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(21);
  }
});
