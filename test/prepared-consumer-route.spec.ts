import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, RouteCode } from "../src";

describe("an explicit route on the consumer of a measured preparation", () => {
  const lead = "Measure 5 mL with oral syringe and take ";
  const from = "2027-01-01T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
  it("keeps both weekday mornings on the measured oral dose", () => {
    const original = parseSig("Measure 5 mL and take by mouth on Monday and Wednesday mornings.");
    const week = { ...query, durationValue: 7, limit: 2, eventClock: { MORN: "08:00" } };
    const labels = (["en", "th"] as const).map(locale =>
      formatSig(original.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }));
    for (const p of [original, ...labels.map(label => parseSig(label))]) {
      expect(p.meta.leftoverText).toBeFalsy();
      for (const dosage of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
        const { stages } = importCanonicalCourse(dosage);
        expect(stages.map(s => s.administrations.length)).toEqual([1]);
        const dose = stages[0].administrations[0];
        expect(dose.amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
        expect(dose.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
        expect(nextDueDoses(dosage, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-06T08:00:00+00:00"]);
        expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 10, unit: "mL" });
      }
    }
  });

  it.each([
    [lead + "by mouth PRN nausea", "nausea"],
    [lead + "by mouth as needed for nausea", "nausea"],
    [lead + "orally PRN nausea", "nausea"],
    [lead + "via clinic route as needed for nausea", "nausea"],
    ["ตวง 5 มล. ด้วยไซริงค์ แล้วกินทางปากเมื่อคลื่นไส้", "คลื่นไส้"],
    ["ตวง 5 มล. ด้วยไซริงค์ แล้วกินทางปาก PRN nausea", "nausea"]
  ])("retains the measured volume, action and indication in %s", (source, reason) => {
    const parsed = parseSig(source, source.includes("clinic route")
      ? { routeMap: { "clinic route": RouteCode["Oral route"] } } : undefined);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const { stages } = importCanonicalCourse(input);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
      expect(row.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "measure" } }, { predicate: { lemma: "take" }, args: [] }
      ]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/as needed/giu)).toHaveLength(1);
      expect(en.match(/nausea/giu)).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("keeps an inhalation method when a phrase also names a different route", () => {
    const p = parseSig("Inhale by mouth as needed for wheezing");
    expect(p.meta.leftoverText).toBeFalsy();
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const row = importCanonicalCourse(v).stages[0].administrations[0];
      expect(row.route?.coding?.some(c => c.code === RouteCode["Oral route"])).toBeFalsy();
      expect(row.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("inhale");
    }
  });
});

describe("dose limits following an indicated administration", () => {
  const lead = "Measure 5 mL with oral syringe and take by mouth ";
  const from = "2027-01-01T00:00:00Z";
  const q = { orderedAt: from, from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 4 };
  it.each([
    [lead + "as needed for fever up to 2 doses", false],
    [lead + "PRN fever, up to 2 doses", false],
    [lead + "if vomiting more than 3 times a day up to 2 doses", false],
    [lead + "every 6 hours PRN fever up to 2 doses", true],
    [lead + "PRN fever every 6 hours, up to 2 doses", true],
    ["Measure 5 mL with oral syringe, then take by mouth every 6 hours as needed for fever, up to 2 doses", true],
    ["Mix 5 mL with water and take by mouth every 6 hours PRN fever, up to 2 doses", true],
    ["ตวง 5 มล. ด้วยไซริงค์ แล้วกินทางปากเมื่อคลื่นไส้ ไม่เกิน 2 ครั้ง", false]
  ] as const)("binds the limit to the measured dose in %s", (source, recurring) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const { stages } = importCanonicalCourse(v);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
      expect(row.asNeeded).toBe(true);
      expect(row.schedule?.recurrence?.countMax).toBe(2);
      expect(nextDueDoses(v, q)).toEqual(recurring
        ? ["2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00"] : []);
      expect(calculateTotalUnits({ ...q, dosage: v }).totalUnits).toBe(10);
    }
  });

  it.each(["Take up to 2 doses if fever", "If fever, take up to 2 doses"])(
    "preserves a comparative amount selected by its own head in %s", source => {
      const p = parseSig(source);
      for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
        const row = importCanonicalCourse(v).stages[0].administrations[0];
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "dose", comparator: "<=" });
        expect(row.schedule?.recurrence?.countMax).toBeUndefined();
      }
    });

  it("leaves the dose unknown when only the indication and limit are supplied", () => {
    const p = parseSig("Take by mouth PRN fever up to 2 doses");
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const row = importCanonicalCourse(v).stages[0].administrations[0];
      expect(row.amounts?.[0]).toBeUndefined();
      expect(row.schedule?.recurrence?.countMax).toBe(2);
      expect(() => calculateTotalUnits({ ...q, dosage: v })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });
});

describe("recurring positions before a prepared dose indication", () => {
  const lead = "Measure 5 mL with oral syringe and take by mouth ";
  const from = "2027-01-01T00:00:00Z";
  const q = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
  it.each([
    [lead + "every morning PRN pain, up to 2 doses", "pain", "02T08:00", 5],
    [lead + "every morning PRN pain up to 2 doses", "pain", "02T08:00", 5],
    ["Measure 5 mL and take every morning PRN pain, up to 2 doses", "pain", "02T08:00", 5],
    ["Mix 5 mL with water and take by mouth every morning PRN pain, up to 2 doses", "pain", "02T08:00", 5],
    ["ตวง 5 มล. ด้วยไซริงค์ แล้วกินทางปากทุกเช้าเมื่อคลื่นไส้ ไม่เกิน 2 ครั้ง", "คลื่นไส้", "02T08:00", 5],
    [lead + "every morning and evening as needed for pain", "pain", "01T19:00", 10],
    [lead + "every Monday PRN pain, up to 2 doses", "pain", "11T00:00", 0]
  ] as const)("keeps the preparation and both timing constraints in %s", (source, reason, second, total) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const { stages } = importCanonicalCourse(v);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
      expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
      expect(row.schedule?.recurrence?.countMax).toBe(total === 10 ? undefined : 2);
      const first = total === 0 ? "04T00:00" : "01T08:00";
      expect(nextDueDoses(v, q)).toEqual([first, second].map(t => "2027-01-" + t + ":00+00:00"));
      expect(calculateTotalUnits({ ...q, dosage: v }).totalUnits).toBe(total);
    }
  });

  it("keeps morning inside a complete symptom", () => {
    const p = parseSig(lead + "PRN morning sickness");
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const row = importCanonicalCourse(v).stages[0].administrations[0];
      expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual(["morning sickness"]);
      expect(nextDueDoses(v, q)).toEqual([]);
    }
  });
});

describe("an explicit measured dose after preparation", () => {
  const lead = "Measure 5 mL with oral syringe and take 2 mL by mouth ";
  const from = "2027-01-01T00:00:00Z";
  const q = { orderedAt: from, from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 4 };
  it.each([
    [lead + "every 6 hours PRN pain, up to 2 doses", "pain", false],
    [lead + "every 6 hours PRN pain up to 2 doses", "pain", false],
    ["Measure 5 mL, take 2 mL every 6 hours PRN pain, up to 2 doses", "pain", false],
    ["Measure 5 mL of Fablephen with oral syringe and take 2 mL every 6 hours PRN pain, up to 2 doses", "pain", false],
    [lead + "every morning PRN pain, up to 2 doses", "pain", true],
    [lead + "at 08:00 PRN pain, up to 2 doses", "pain", true],
    ["ตวง 5 มล. ด้วยไซริงค์ และกิน 2 มล. ทางปากทุกเช้าเมื่อคลื่นไส้ ไม่เกิน 2 ครั้ง", "คลื่นไส้", true],
    ["ตวงยา 5 มล. แล้วกิน 2 มล. ทุก 6 ชั่วโมง ถ้าปวด ไม่เกิน 2 ครั้ง", "ปวด", false],
    ["ตวงยา 5 มล. และกิน 2 มล. ทางปากทุกเช้าเมื่อคลื่นไส้ ไม่เกิน 2 ครั้ง", "คลื่นไส้", true]
  ] as const)("counts only the administered amount in %s", (source, reason, morning) => {
    const product = source.includes("Fablephen");
    const p = parseSig(source, product ? {
      instructionConceptMap: { Fablephen: { role: AdviceArgumentRole.Material, code: "clinic", display: "Fablephen" } }
    } : undefined);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const { stages } = importCanonicalCourse(v);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      const measure = row.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "measure");
      expect(measure?.args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 5, unit: "mL" });
      if (product) expect(measure?.args.find(a => a.text === "Fablephen")?.coding?.code).toBe("clinic");
      expect(row.amounts).toMatchObject([{ quantity: { value: 2, unit: "mL" } }]);
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
      expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
      expect(row.schedule?.recurrence?.countMax).toBe(2);
      expect(nextDueDoses(v, q)).toEqual(morning
        ? ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]
        : ["2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00"]);
      expect(calculateTotalUnits({ ...q, dosage: v }).totalUnits).toBe(morning ? 2 : 4);
    }
  });

  it("keeps an immediate time on the amount actually taken", () => {
    const p = parseSig(lead + "now if needed");
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      expect(nextDueDoses(v, q)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ ...q, dosage: v }).totalUnits).toBe(2);
      expect(importCanonicalCourse(v).stages[0].administrations[0].asNeeded).toBe(true);
    }
  });

  it("retains both doses when both heads actually administer", () => {
    const p = parseSig("Take 5 mL every morning and take 2 mL every evening");
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const rows = importCanonicalCourse(v).stages[0].administrations;
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([5, 2]);
      expect(calculateTotalUnits({ ...q, dosage: v }).totalUnits).toBe(7);
    }
  });
});

it("retains a separate bedtime tablet after the measured liquid and its explicit route", () => {
  const p = parseSig("ตวง 5 มล. ด้วยไซริงค์ และกิน 2 มล. ทางปาก แล้วกิน 1 เม็ดก่อนนอน", { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
    const { stages } = importCanonicalCourse(v);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const liquid = stages[0].administrations[0], tablet = stages[1].administrations[0];
    expect(liquid.amounts).toMatchObject([{ quantity: { value: 2, unit: "mL" } }]);
    expect(liquid.syntax?.instructionGraph?.actions[0].args.find(a => a.role === "amount")?.quantity)
      .toMatchObject({ value: 5, unit: "mL" });
    expect(liquid.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
    expect(tablet.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(tablet.schedule?.recurrence?.anchors).toContain("HS");
    const from = "2027-01-01T00:00:00Z";
    const q = { from, orderedAt: from, limit: 2, timeZone: "UTC" };
    expect(nextDueDoses(v, q)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: v, ...q, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

describe("an occurrence limit without a selected amount", () => {
  const from = "2027-01-04T00:00:00Z";
  const q = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 4 };
  it.each([
    ["If dizzy up to 2 doses", "404640003", false, false],
    ["Up to 2 doses if fever", "386661006", false, false],
    ["If dizzy up to 2 doses every 6 hours", "404640003", true, false],
    ["If dizzy every 6 hours up to 2 doses", "404640003", true, false],
    ["PRN pain up to 2 doses q6h", "22253000", true, false],
    ["ถ้าเวียนศีรษะ ไม่เกิน 2 ครั้ง ทุก 6 ชั่วโมง", "404640003", true, false],
    ["ถ้าเวียนศีรษะ ทุก 6 ชั่วโมง ไม่เกิน 2 ครั้ง", "404640003", true, false],
    ["If dizzy up to 2 doses per day", "404640003", false, true],
    ["If dizzy up to twice daily", "404640003", false, true],
    ["ถ้าเวียนศีรษะ ไม่เกิน 2 ครั้งต่อวัน", "404640003", false, true]
  ] as const)("preserves the indication and leaves the dose unknown in %s", (source, code, timed, daily) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const { stages } = importCanonicalCourse(v);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason?.coding?.code).toBe(code);
      expect(row.amounts?.[0]).toBeUndefined();
      const recurrence = row.schedule?.recurrence;
      if (daily) {
        expect(recurrence?.occurrenceCap).toMatchObject({ max: 2, period: 1, periodUnit: "d" });
        expect(recurrence?.countMax).toBeUndefined();
      } else expect(recurrence?.countMax).toBe(2);
      if (timed) expect(recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(nextDueDoses(v, q)).toEqual(timed
        ? ["2027-01-04T00:00:00+00:00", "2027-01-04T06:00:00+00:00"] : []);
      expect(() => calculateTotalUnits({ ...q, dosage: v })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it.each(["If dizzy up to 2 mL every 6 hours", "If dizzy up to 2 tablets every 6 hours"])(
    "keeps an actual comparative quantity in %s", source => {
      const p = parseSig(source);
      for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
        const row = importCanonicalCourse(v).stages[0].administrations[0];
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, comparator: "<=" });
        expect(row.schedule?.recurrence?.countMax).toBeUndefined();
        expect(row.asNeeded).toBe(true);
        expect(calculateTotalUnits({ ...q, dosage: v }).totalUnits).toBe(56);
      }
    });
});

describe("ordered indicated preparations", () => {
  it("keeps a separate signed dose, timing, count and reason on every stage", () => {
    const source = "Measure 2 mL with oral syringe and take via clinic route every morning PRN pain, up to 2 doses; then " +
      "Measure 3 mL with oral syringe and take via clinic route every evening PRN fever, up to 3 doses; then " +
      "Measure 4 mL with oral syringe and take via clinic route every morning PRN nausea, up to 4 doses";
    const parsed = parseSig(source, { routeMap: { "clinic route": RouteCode["Oral route"] } });
    expect(parsed.meta.leftoverText).toBeFalsy();
    const doses = [2, 3, 4], times = ["MORN", "EVE", "MORN"], reasons = ["pain", "fever", "nausea"];
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const { stages } = importCanonicalCourse(input);
      expect(stages.map(s => s.administrations.length)).toEqual([1, 1, 1]);
      for (let i = 0; i < doses.length; i++) {
        const row = stages[i].administrations[0];
        expect(row.amounts).toMatchObject([{ quantity: { value: doses[i], unit: "mL" } }]);
        expect(row.asNeeded).toBe(true);
        expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reasons[i]]);
        expect(row.schedule?.recurrence).toMatchObject({ anchors: [times[i]], countMax: doses[i] });
        expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Oral route"] }));
        expect(row.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["measure", "take"]);
      }
    }
  });
});
