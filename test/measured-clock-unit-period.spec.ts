import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, getMedicationInstructionAction, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function forms(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.leftoverText?.trim() || "").toBe("");
  expect(p.fhirNext.renderedInstruction).toBe(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

const en = "Take 5 mL at 8 am and 9 pm. ";
const th = "กิน 5 มล เวลา 08:00 และ 21:00 น. ";

it.each([
  en + "Avoid 5 mL at 9 pm.",
  th + "งด 5 มล เวลา 21:00 น.",
  en + "Withhold 5 mL at 9 pm.",
  en + "Omit 5 mL. at 21:00.",
  "Take 5 mL at 8 am and 9 pm; skip 5 mL at 9 pm.",
  th + "งดยา 5 มล เวลา 21:00 น.",
  th + "ห้ามกิน 5 มล. เวลา 21:00 น.",
  en + "Hold 5 mL. from 8 pm to 10 pm.",
  en + "Withhold 5 mL. between 8 pm and 10 pm.",
  en + "Hold 5 mL 20:00 to 22:00.",
  en + "Do not take 5 mL. from 8 pm to 10 pm.",
  th + "งด 5 มล. ตั้งแต่ 20:00 ถึง 22:00 น.",
  th + "งดยา 5 มล ตั้งแต่เวลา 20:00 ถึง 22:00 น.",
  th + "ห้ามกิน 5 มล. ตั้งแต่ 20:00 ถึง 22:00 น."
])("keeps the measured restriction on its own clock window in %s", source => {
  for (const dosage of forms(source)) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(members[0].conditionTarget?.timeOfDay).toEqual(["21:00:00"]);
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(dosage, query)).toThrow(error);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(error);
  }
});

it.each([
  en + "Avoid 2 mL at 9 pm on Friday.",
  en + "Avoid 2 mL on Friday before 9.",
  th + "ห้ามกิน 2 มล วันศุกร์ ก่อนเวลา 9",
  en + "Withhold 2 mL Friday at 9 pm.",
  th + "งดยา 5 มล วันศุกร์ เวลา 22:00 น.",
  th + "งด 2 มล ก่อนเวลา 21:00 น. วันศุกร์",
  en + "Do not take 2 mL on Friday before 9 pm.",
  en + "Avoid 5 mL of honey before 9 pm on Friday.",
  en + "Withhold 2 mL at 9 pm.",
  en + "Avoid 2 mL at 9 pm.",
  en + "Omit 5 mL at 10 pm.",
  th + "งดยา 5 มล เวลา 22:00 น.",
  th + "งดยา 5 มล เวลา 22:00 น. วันศุกร์",
  "Take 5 mL at 8 am and 9 pm withhold 2 mL at 9 pm on Friday."
])("retains an unmatched measured hold without removing either dose in %s", source => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions).toHaveLength(1);
    expect(rows[0].conditionTarget).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70 });
    expect(nextDueDoses(dosage, query).slice(0, 2)).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00"
    ]);
  }
});

it.each([
  "Take 5 mL at 8 am and 9 pm withhold 5 mL at 9 pm on Friday.",
  "Take 5 mL at 8 am and 9 pm skip 5 mL at 21:00 Friday.",
  th + "งดยา 5 มล เวลา 21:00 น. วันศุกร์",
  th + "ห้ามกิน 5 มล เวลา 21:00 น. วันศุกร์",
  th + "ห้ามกิน 5 มล. เวลา 21:00 วันศุกร์",
  en + "Avoid 5 mL at 9 pm on Friday.",
  en + "Hold 5 mL Friday at 9 pm.",
  en + "Do not take 5 mL. Friday at 9 pm.",
  en + "Do not take 5 mL. on Friday at 9 pm.",
  th + "ห้ามกิน 5 มล. ในวันศุกร์ เวลา 21:00 น.",
  en + "Avoid 5 mL. Friday at 9 pm.",
  th + "งด 5 มล วันศุกร์ เวลา 21:00 น.",
  th + "งด 5 มล. วันศุกร์ เวลา 21:00 น.",
  th + "งดยา 5 มล วันศุกร์ เวลา 21:00",
  th + "งดยา 5 มล ในวันศุกร์ เวลา 21:00 น.",
  th + "ห้ามกิน 5 มล ในวันศุกร์ เวลา 21:00 น.",
  th + "งด 5 มล. เวลา 21:00 น. วันศุกร์",
  en + "Do not take 5 mL at 9 pm Friday.",
  "กิน 5 มล เวลา 08:00 และ 21:00 งดยา 5 มล เวลา 21:00 วันศุกร์",
  en + "Hold 5 mL. from 8 pm to 10 pm on Friday.",
  en + "Avoid 5 mL from 8 pm to 10 pm on Friday.",
  th + "งด 5 มล. ตั้งแต่ 20:00 ถึง 22:00 น. วันศุกร์",
  th + "งดยา 5 มล ตั้งแต่ 20:00 ถึง 22:00 น. วันศุกร์"
])("selects only the overlapping dose on the specified weekday in %s", source => {
  for (const dosage of forms(source)) {
    const times = nextDueDoses(dosage, query);
    expect(times).toContain("2027-01-08T08:00:00+00:00");
    expect(times).not.toContain("2027-01-08T21:00:00+00:00");
    expect(times).toContain("2027-01-09T21:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 65, unit: "mL" });
  }
});

it.each(["Do not take 5 mL on Friday before 9 pm.", "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น.",
  "Hold 5 mL. from 8 pm to 10 pm.", "งดยา 5 มล. ตั้งแต่ 20:00 ถึง 22:00 น.",
  "ห้ามกิน 5 มล เวลา 21:00 น.", "ห้ามกิน 1 เม็ด เวลา 21:00 น."])(
  "never converts a standalone clock restriction into a dose in %s", source => {
    for (const dosage of forms(source)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "missing-dose" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/\buse\b/i);
    }
  });

it.each([
  "Take 1 tablet at 8 am and 9 pm. Avoid 1 tablet at 9 pm on Friday.",
  "กิน 1 เม็ด เวลา 08:00 และ 21:00 น. งด 1 เม็ด วันศุกร์ เวลา 21:00 น.",
  "กิน 1 เม็ด เวลา 08:00 และ 21:00 น. งด 1 เม็ด เวลา 21:00 น. วันศุกร์"
])("keeps the weekday with the selected tablet and clock in %s", source => {
  for (const dosage of forms(source)) {
    const times = nextDueDoses(dosage, query);
    expect(times).toContain("2027-01-08T08:00:00+00:00");
    expect(times).not.toContain("2027-01-08T21:00:00+00:00");
    expect(times).toContain("2027-01-09T21:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 13, unit: "tab" });
  }
});

it("distinguishes a configured measured dose from an independent object at the same time", () => {
  const source = en + "Avoid 5 lune at 9 pm on Friday.";
  const unitMap = { lune: "mL" };
  for (const dosage of forms(source, { unitMap })) {
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 65 });
  }
  for (const dosage of forms(source, { unitMap, instructionConceptMap: {
    lune: { role: AdviceArgumentRole.Object, code: "sweets", display: "sweets" }
  } })) {
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70 });
    expect(nextDueDoses(dosage, query)).toContain("2027-01-08T21:00:00+00:00");
  }
});

it.each([
  ["before", "21:00", en + "Do not take 5 mL on Friday before 9 pm."],
  ["after", "08:00", en + "Withhold 5 mL after 8 am on Friday."],
  ["before", "08:00", en + "Avoid 5 mL Friday before 8 am."],
  ["before", "21:00", en + "Hold 5 mL. before 9 pm Friday."],
  ["before", "21:00", th + "ห้ามกิน 5 มล วันศุกร์ ก่อนเวลา 21:00 น."],
  ["after", "21:00", th + "ห้ามกิน 5 มล วันศุกร์ หลังเวลา 21:00"],
  ["before", "21:00", th + "งดยา 5 มล. วันศุกร์ ก่อนเวลา 21:00 น."],
  ["before", "21:00", th + "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น."],
  ["before", "21:00", th + "งด 5 มล ก่อนเวลา 21:00 น. วันศุกร์"],
  ["after", "08:00", th + "งดยา 5 มล หลังเวลา 08:00 น. ในวันศุกร์"],
  ["before", "21:00", th + "ห้ามกิน 5 มล ในวันศุกร์ ก่อนเวลา 21:00 น."]
])("applies a strict %s %s cutoff to Friday alone in %s", (direction, clock, source) => {
  const expected: string[] = [];
  for (let day = 4; day <= 10; day++) {
    for (const time of ["08:00", "21:00"]) {
      if (day === 8 && (direction === "before" ? time < clock : time > clock)) continue;
      expected.push("2027-01-" + (day < 10 ? "0" : "") + day + "T" + time + ":00+00:00");
    }
  }
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(rows[0].conditionTarget).toMatchObject({
      dose: { value: 5, unit: "mL" }, excludedWeekdays: ["fri"],
      clockLimit: { relation: direction, time: clock + ":00" }
    });
    const args = rows[0].syntax?.instructionGraph?.actions[0].args;
    expect(args?.some(a => a.relation === direction && a.normalized === clock + ":00")).toBe(true);
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain(direction + " ");
    expect(label).toContain("Friday");
    expect(nextDueDoses(dosage, query).filter(time => time < "2027-01-11")).toEqual(expected);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: expected.length * 5, unit: "mL" });
  }
});

it.each(["Avoid", "Withhold", "Do not take"])("checks the configured object before binding a limit on %s", head => {
  const source = en + head + " 5 lune before 9 pm on Friday.";
  const unitMap = { lune: "mL" };
  for (const dosage of forms(source, { unitMap })) {
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 65 });
  }
  for (const dosage of forms(source, { unitMap, instructionConceptMap: {
    lune: { role: AdviceArgumentRole.Object, code: "sweets", display: "sweets" }
  } })) {
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70 });
    expect(nextDueDoses(dosage, query)).toContain("2027-01-08T08:00:00+00:00");
  }
});

it.each([
  [en + "Withhold 5 mL before 9 Friday.", "before 9"],
  [en + "Withhold 5 mL on Friday before 9.", "before 9"],
  [en + "Do not take 5 mL before 9 on Friday.", "before 9"],
  [en + "Avoid 5 mL Friday before 9.", "before 9"],
  [en + "Hold 5 mL on Friday after 8.", "after 8"],
  [en + "Avoid 5 mL on Friday before 09:99.", "before 09:99"],
  [th + "งด 5 มล ก่อนเวลา 9 วันศุกร์", "before 9"],
  [th + "งดยา 5 มล วันศุกร์ หลังเวลา 8", "after 8"],
  [th + "ห้ามกิน 5 มล วันศุกร์ ก่อนเวลา 9", "before 9"]
])("leaves just the selected Friday unresolved for a missing or invalid clock in %s (%s)", (source, phrase) => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(rows[0].conditionTarget).toMatchObject({
      excludedWeekdays: ["fri"], incompleteClockWindow: true, allocationUnresolved: true
    });
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain(phrase);
    expect(nextDueDoses(dosage, { ...query, limit: 8 })[7]).toBe("2027-01-07T21:00:00+00:00");
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(dosage, { ...query, limit: 9 })).toThrow(error);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(error);
  }
});

it.each([
  en + "Withhold 5 mL on Friday before 9 mL.",
  en + "Avoid 5 mL on Friday before 9 mL.",
  en + "Hold 5 mL on Friday before 9 mL."
])("keeps a measured complement inside the directive in %s", source => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].conditionTarget).toBeUndefined();
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("before 9 mL");
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70, unit: "mL" });
  }
});

it.each([
  en + "Withhold 5 mL on Friday before 9 if dizzy.",
  en + "Do not take 5 mL on Friday before 9 if dizzy.",
  en + "Avoid 5 mL before 9 Friday if dizzy.",
  th + "งด 5 มล วันศุกร์ ก่อนเวลา 9 ถ้าเวียนศีรษะ",
  th + "ห้ามกิน 5 มล ก่อนเวลา 9 วันศุกร์ ถ้าเวียนศีรษะ"
])("limits the unresolved hour to the guarded weekday in %s", source => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].conditionTarget).toMatchObject({
      excludedWeekdays: ["fri"], incompleteClockWindow: true, allocationUnresolved: true,
      condition: { kind: "not", condition: { kind: "state" } }
    });
    const check = { ...query, dosage };
    // The condition is the permission to administer, i.e. absence of dizziness.
    expect(calculateTotalUnits({ ...check, evaluateCondition: () => true }).totalUnits).toBe(70);
    expect(calculateTotalUnits({ ...check, durationValue: 4, evaluateCondition: () => {
      throw new Error("outside the selected weekday");
    } }).totalUnits).toBe(40);
    expect(() => calculateTotalUnits({ ...check, evaluateCondition: () => false }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});

it("leaves the incomplete terminal hour unresolved", () => {
  for (const dosage of forms(en + "Hold 5 mL. from 8 pm to 10.")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.conditionTarget?.incompleteClockWindow).toBe(true);
    expect(row.conditionTarget?.timeOfDay).toBeUndefined();
    expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});

it.each([
  ["งดยา 5 มล วันศุกร์ ก่อนเวลา 21:00 น.", "08:00"],
  ["งด 5 มล ก่อนเวลา 21:00 น. วันศุกร์", "08:00"],
  ["ห้ามกิน 5 มล วันศุกร์ หลังเวลา 08:00 น.", "21:00"],
  ["ห้ามกิน 5 มล ก่อนเวลา 21:00 น. วันศุกร์", "08:00"],
  ["งดยา 5 มล หลังเวลา 08:00 น. วันศุกร์", "21:00"]
])("guards Friday across the selected clock unit in %s", (warning, time) => {
  for (const dosage of forms(th + warning + " ถ้าเวียนศีรษะ")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].conditionTarget).toMatchObject({
      excludedWeekdays: ["fri"], dose: { value: 5, unit: "mL" },
      condition: { kind: "not", condition: { kind: "state", finding: { code: "404640003" } } }
    });
    const held = "2027-01-08T" + time + ":00+00:00";
    const calls: string[] = [];
    const allowed = calculateTotalUnits({ ...query, dosage, evaluateCondition: (_, at) => {
      calls.push(at);
      return true;
    } });
    expect(calls).toEqual([held]);
    expect(allowed.totalUnits).toBe(70);
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: () => false }).totalUnits).toBe(65);
    const all = nextDueDoses(dosage, { ...query, evaluateCondition: () => true }).filter(t => t < "2027-01-11");
    const due = nextDueDoses(dosage, { ...query, evaluateCondition: () => false }).filter(t => t < "2027-01-11");
    expect(all).toHaveLength(14);
    expect(all).toContain(held);
    expect(due).toEqual(all.filter(t => t !== held));
    expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/if dizz/i);
  }
});

it.each(["งดยา", "งด", "ห้ามกิน"])("retains the predicate on the daily clock of %s", head => {
  for (const dosage of forms(th + head + " 5 มล เวลา 21:00 น. ถ้าเวียนศีรษะ")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
    expect(rows[1].predicate).toMatchObject({
      kind: "not", condition: { kind: "state", finding: { code: "404640003" } }
    });
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: () => false }).totalUnits).toBe(35);
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: () => true }).totalUnits).toBe(70);
  }
  for (const dosage of forms(th + head + " 5 มล ก่อนเวลา 21:00 น. ถ้าเวียนศีรษะ")) {
    const [row] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(row.conditionTarget).toBeUndefined();
    expect(row.syntax?.instructionGraph?.relations?.some(edge => edge.kind === "if")).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(70);
  }
});

it("retains a provider finding after a clock unit and respects a separate consequent", () => {
  const text = "ลูนาฟู", coding = { system: "urn:test", code: "local-1" };
  const prefix = th + "งดยา 5 มล วันศุกร์ ก่อนเวลา 21:00 น. ถ้า";
  for (const dosage of forms(prefix + text, { symptomMap: { [text]: { text, coding } } })) {
    const [row] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(row.conditionTarget?.condition).toMatchObject({ kind: "not", condition: { finding: coding } });
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: () => true }).totalUnits).toBe(70);
  }
  for (const dosage of forms(prefix + "เวียนศีรษะ กิน 2 มล เวลา 22:00")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].conditionTarget?.condition).toBeUndefined();
    expect(rows[0].conditionTarget?.clockLimit).toMatchObject({ relation: "before", time: "21:00:00" });
    expect(rows[1]).toMatchObject({ asNeeded: true, amounts: [{ quantity: { value: 2, unit: "mL" } }] });
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 79, quantityKind: "maximum" });
  }
});

it.each([
  ["งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น.", "และ", "all", 65],
  ["งดยา 5 มล วันศุกร์ ก่อนเวลา 21:00 น.", "หรือ", "any", 65],
  ["ห้ามกิน 5 มล เวลา 21:00 น.", "และ", "all", 35],
  ["งดยา 5 มล เวลา 21:00 น.", "หรือ", "any", 35]
] as const)("preserves %s followed by the compound guard %s", (warning, link, kind, held) => {
  const source = th + warning + " ถ้าเวียนศีรษะ" + link + "มีไข้";
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    const selected = rows[rows.length - 1];
    expect(selected.conditionTarget?.condition ?? selected.predicate).toMatchObject({
      kind: "not", condition: { kind, conditions: [
        { kind: "state", finding: { code: "404640003" } },
        { kind: "state", finding: { code: "386661006" } }
      ] }
    });
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain(kind === "all" ? "dizziness and fever" : "dizziness or fever");
    const totals: number[] = [];
    for (const dizzy of [true, false]) for (const fever of [true, false]) {
      const evaluateCondition: NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]> =
        condition => evaluateMedicationCondition(condition, { เวียนศีรษะ: dizzy, ไข้: fever, มีไข้: fever });
      const expected = (kind === "all" ? dizzy && fever : dizzy || fever) ? held : 70;
      totals.push(calculateTotalUnits({ ...query, dosage, evaluateCondition }).totalUnits);
      const due = nextDueDoses(dosage, { ...query, evaluateCondition }).filter(t => t < "2027-01-11");
      expect(due).toHaveLength(expected / 5);
    }
    expect(totals).toEqual(kind === "all" ? [held, 70, 70, 70] : [held, held, held, 70]);
  }
});

it.each([
  ["งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น.", "", 65],
  ["งดยา 5 มล วันศุกร์ ก่อนเวลา 21:00 น.", "ถ้ามีผื่น", 65],
  ["ห้ามกิน 5 มล เวลา 21:00 น.", "ถ้ามีผื่น", 35],
  ["งดยา 5 มล ก่อนเวลา 21:00 น.", "ถ้ามีผื่น", 70]
] as const)("closes the finding before a coordinated call in %s and keeps its own guard %s", (warning, tail, held) => {
  const source = th + warning + " ถ้าเวียนศีรษะและโทรหาแพทย์" + tail;
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    const graph = rows[rows.length - 1].syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(2);
    expect(graph.actions[1].predicate.lemma).toBe("call");
    const expected = [{ toActionIndex: 0, condition: { coding: { code: "404640003" } } }];
    if (tail) expected.push({ toActionIndex: 1, condition: { coding: { code: "271807003" } } });
    expect(graph.relations?.filter(r => r.kind === "if")).toMatchObject(expected);
    for (const dizzy of [true, false]) for (const rash of [true, false]) {
      const evaluateCondition: NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]> =
        c => evaluateMedicationCondition(c, { เวียนศีรษะ: dizzy, มีผื่น: rash });
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition }).totalUnits).toBe(dizzy ? held : 70);
      const due = nextDueDoses(dosage, { ...query, evaluateCondition }).filter(t => t < "2027-01-11");
      expect(due).toHaveLength((dizzy ? held : 70) / 5);
    }
  }
});

it("retains a separately coordinated administration after the guarded Friday hold", () => {
  const source = th + "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น. ถ้าเวียนศีรษะและกิน 2 มล เวลา 22:00";
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].conditionTarget?.condition).toMatchObject({ kind: "not", condition: { finding: { code: "404640003" } } });
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
    expect(rows[1].asNeeded).toBeFalsy();
    for (const dizzy of [true, false]) {
      const evaluateCondition: NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]> =
        c => evaluateMedicationCondition(c, { เวียนศีรษะ: dizzy });
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition }).totalUnits).toBe(dizzy ? 79 : 84);
    }
  }
});

it.each(["ลูนาฟู", "เวียนศีรษะและ", "เวียนศีรษะหรือ"])(
  "keeps the uncoded state %s unresolved only at the affected Friday clock", text => {
    for (const dosage of forms(th + "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น. ถ้า" + text)) {
      const [row] = importCanonicalCourse(dosage).stages[0].administrations;
      const guard = row.conditionTarget?.condition;
      expect(guard).toMatchObject({ kind: "not", condition: { kind: "state", text } });
      if (guard?.kind === "not" && guard.condition.kind === "state") expect(guard.condition.finding).toBeUndefined();
      expect(calculateTotalUnits({ ...query, durationValue: 3, dosage }).totalUnits).toBe(30);
      const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(unresolved);
      expect(() => nextDueDoses(dosage, query)).toThrow(unresolved);
      const calls: string[] = [];
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: (_, at) => {
        calls.push(at);
        return true;
      } }).totalUnits).toBe(70);
      expect(calls).toEqual(["2027-01-08T08:00:00+00:00"]);
    }
  }
);

it.each([["และ", "all", false], ["หรือ", "any", true]] as const)(
  "keeps the uncoded operand after %s and evaluates only decisive combinations", (link, kind, decisive) => {
    for (const dosage of forms(th + "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น. ถ้าเวียนศีรษะ" + link + "ลูนาฟู")) {
      const [row] = importCanonicalCourse(dosage).stages[0].administrations;
      expect(row.conditionTarget?.condition).toMatchObject({
        kind: "not", condition: { kind, conditions: [
          { kind: "state", finding: { code: "404640003" } }, { kind: "state", text: "ลูนาฟู" }
        ] }
      });
      const total = (dizzy: boolean) => calculateTotalUnits({ ...query, dosage,
        evaluateCondition: c => evaluateMedicationCondition(c, { เวียนศีรษะ: dizzy }) }).totalUnits;
      expect(total(decisive)).toBe(decisive ? 65 : 70);
      expect(() => total(!decisive)).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  }
);

it("keeps an uncoded state on the hold before a separately guarded call", () => {
  for (const dosage of forms(th + "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น. ถ้าลูนาฟูและโทรหาแพทย์ถ้ามีผื่น")) {
    const [row] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(row.syntax?.instructionGraph?.relations?.filter(edge => edge.kind === "if")).toMatchObject([
      { toActionIndex: 0, condition: { text: "ลูนาฟู" } }, { toActionIndex: 1, condition: { coding: { code: "271807003" } } }
    ]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});

it.each(["กิน 2 มล เวลา 22:00", "2 มล เวลา 22:00"])(
  "does not absorb the consequent %s into an uncoded state", consequent => {
    for (const dosage of forms(th + "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น. ถ้าลูนาฟู " + consequent)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows[0].conditionTarget?.condition).toBeUndefined();
      expect(rows[1]).toMatchObject({ asNeeded: true, amounts: [{ quantity: { value: 2, unit: "mL" } }] });
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 79, quantityKind: "maximum" });
    }
  }
);

it.each([
  [th, "ถ้าเวียนศีรษะ 2 เม็ด", "tab", "เวียนศีรษะ", 14],
  [th, "ถ้าเวียนศีรษะ 2 มล", "mL", "เวียนศีรษะ", 14],
  [th, "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น. ถ้าลูนาฟู 2 เม็ด", "tab", "ลูนาฟู", 13],
  [th, "งด 5 มล วันศุกร์ ก่อนเวลา 21:00 น. ถ้าเวียนศีรษะ 2 มล", "mL", "เวียนศีรษะ", 13],
  [th, "ถ้าเวียนศีรษะ กิน 2 เม็ด", "tab", "เวียนศีรษะ", 14],
  [en, "If dizzy 2 tablets", "tab", "dizziness", 14],
  [en, "If dizzy 2 mL", "mL", "dizziness", 14]
] as const)("keeps both original clocks separate from the indicated amount in %s%s", (prefix, tail, unit, reason, count) => {
  for (const dosage of forms(prefix + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(2);
    const [scheduled, indicated] = stages[0].administrations;
    expect(scheduled.amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(scheduled.schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(scheduled.asNeeded).toBeFalsy();
    expect(indicated.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit });
    expect(indicated.asNeeded).toBe(true);
    expect(indicated.syntax?.prn?.reasons?.map(item => item.text)).toEqual([reason]);
    expect(indicated.schedule?.recurrence?.clocks).toBeUndefined();
    expect(indicated.conditionTarget).toBeUndefined();
    const due = nextDueDoses(dosage, query).filter(t => t < "2027-01-11");
    expect(due).toHaveLength(count);
    expect(due.indexOf("2027-01-08T08:00:00+00:00") >= 0).toBe(count === 14);
    expect(due).toContain("2027-01-08T21:00:00+00:00");
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains an unresolved measured clock target before an indicated amount", () => {
  for (const dosage of forms(th + "งด 5 มล เวลา 21:00 น. ถ้าเวียนศีรษะ 2 เม็ด")) {
    const [daily, indicated] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(daily.conditionTarget?.timeOfDay).toEqual(["21:00:00"]);
    expect(indicated.conditionTarget).toBeUndefined();
    expect(indicated.asNeeded).toBe(true);
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(dosage, query)).toThrow(error);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(error);
  }
});

it.each([
  ["", 60, 12],
  [". If dizzy, take 2 mL at 10 pm", 74, 19]
] as const)("keeps a configured weekday target separate from its following command (%s)", (suffix, total, count) => {
  for (const dosage of forms(en + "Hold 5 lune on Friday" + suffix, { unitMap: { lune: "mL" } })) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(suffix ? [5, 2] : [5]);
    expect(rows[0].asNeeded).toBeFalsy();
    if (suffix) expect(rows[1].syntax?.prn?.reasons?.map(item => item.text)).toEqual(["dizziness"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    const due = nextDueDoses(dosage, { ...query, limit: 40 }).filter(t => t < "2027-01-11");
    expect(due).toHaveLength(count);
    expect(due.filter(t => t.startsWith("2027-01-08"))).toEqual(suffix ? ["2027-01-08T22:00:00+00:00"] : []);
  }
});

it.each([
  [en + "Hold 5 mL on Friday if dizzy take 2 mL at 10 pm", "dizziness", 74, 19],
  [th + "งด 5 มล วันศุกร์ ถ้าเวียนศีรษะ 2 มล เวลา 22:00", "เวียนศีรษะ", 74, 19],
  [th + "งด 5 มล ก่อนเวลา 21:00 น. วันศุกร์ ถ้าเวียนศีรษะ กิน 2 มล เวลา 22:00", "เวียนศีรษะ", 79, 20],
  [en + "Hold 5 mL on Friday before 9 pm if dizzy take 2 mL every 6 hours up to 2 doses", "dizziness", 69, 15],
  [en + "Withhold 5 mL on Friday before 9 pm if unusual symptom take 2 mL every 8 hours up to 2 doses", "unusual symptom", 69, 15],
  [en + "Hold 5 mL on Friday before 9 pm if dizzy take 2 mL every 6 hours up to 2 times", "dizziness", 69, 15],
  [th + "งด 5 มล วันศุกร์ ถ้าเวียนศีรษะ กิน 2 มล ทุก 6 ชั่วโมง ไม่เกิน 2 ครั้ง", "เวียนศีรษะ", 64, 14]
] as const)("preserves the measured consequent and its own maximum after a hold in %s", (source, reason, total, count) => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].conditionTarget?.condition).toBeUndefined();
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].syntax?.prn?.reasons?.map(item => item.text)).toEqual([reason]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: total, quantityKind: "maximum" });
    const due = nextDueDoses(dosage, { ...query, limit: 40 }).filter(t => t < "2027-01-11");
    expect(due).toHaveLength(count);
    expect(due).not.toContain("2027-01-08T08:00:00+00:00");
  }
});

it.each([
  [en + "Hold 5 mL on Friday if dizzy or fever take 2 mL", ["dizziness", "fever"]],
  [th + "งด 5 มล วันศุกร์ ถ้าเวียนศีรษะและมีไข้ กิน 2 มล", ["เวียนศีรษะและมีไข้"]],
  [th + "งด 5 มล วันศุกร์ ถ้าลูนาฟู 2 มล", ["ลูนาฟู"]]
] as const)("keeps an untimed measured consequent separate from the Friday restriction in %s", (source, reasons) => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].syntax?.prn?.reasons?.map(item => item.text)).toEqual(reasons);
    expect(nextDueDoses(dosage, query).filter(t => t < "2027-01-11")).toHaveLength(12);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  en + "Hold 5 mL on Friday if dizzy after taking 2 tablets",
  en + "Hold 5 mL on Friday if dizzy after 2 doses",
  en + "Hold 5 mL on Friday before 9 pm if dizzy up to 2 doses",
  th + "งด 5 มล วันศุกร์ ถ้าเวียนศีรษะจากการกิน 2 เม็ด",
  th + "งด 5 มล วันศุกร์ ถ้าเวียนศีรษะหลังรับประทาน 2 เม็ด"
])("does not infer a measured consequent from an activity or count in %s", source => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(rows[0].conditionTarget?.condition).toBeDefined();
    expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});

it.each(["Avoid", "Do not take", "Withhold"])(
  "closes %s on its own weekday before a new measured consequent", head => {
    for (const dosage of forms(en + head + " 5 mL on Friday if dizzy take 2 mL")) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows[1].asNeeded).toBe(true);
      expect(rows[1].syntax?.prn?.reason?.coding?.code).toBe("404640003");
      expect(rows[1].conditionTarget).toBeUndefined();
      expect(nextDueDoses(dosage, query).filter(t => t < "2027-01-11")).toHaveLength(12);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  }
);

it("keeps both postposed guards when the next measured consequent is already qualified", () => {
  for (const dosage of forms(en + "Hold 5 mL on Friday if dizzy take 2 mL if fever")) {
    const [first, second] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(first.conditionTarget?.condition).toMatchObject({ kind: "not", condition: { finding: { code: "404640003" } } });
    expect(second.syntax?.prn?.reason?.coding?.code).toBe("386661006");
    expect(second.conditionTarget).toBeUndefined();
  }
});

it.each([
  ["ถ้าเวียนศีรษะ ครึ่งเม็ด", "เวียนศีรษะ", 0.5],
  ["ถ้าเวียนศีรษะ ครั้งละ 1-2 เม็ด", "เวียนศีรษะ", 0],
  ["ถ้าเวียนศีรษะ 1-2 เม็ด", "เวียนศีรษะ", 0],
  ["If dizzy half a tablet", "dizziness", 0.5],
  ["If dizzy two tablets", "dizziness", 2],
  ["If dizzy 1-2 tablets", "dizziness", 0]
] as const)("keeps the lexical amount outside the indication in %s", (source, reason, dose) => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].syntax?.prn?.reason).toMatchObject({ text: reason, coding: { code: "404640003" } });
    if (dose) expect(rows[0].amounts).toMatchObject([{ quantity: { value: dose, unit: "tab" } }]);
    else expect(rows[0].amounts).toMatchObject([{ range: {
      low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" }
    } }]);
    expect(nextDueDoses(dosage, query)).toHaveLength(0);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["", "ถ้าเวียนศีรษะ", "เวียนศีรษะ", 4],
  [th, "ถ้าเวียนศีรษะ", "เวียนศีรษะ", 74],
  [th + "งด 5 มล วันศุกร์ ", "ถ้าเวียนศีรษะ", "เวียนศีรษะ", 64],
  [th + "งด 5 มล วันศุกร์ ", "ถ้าลูนาฟู ", "ลูนาฟู", 64],
  [th + "งด 5 มล วันศุกร์ ", "ถ้าเวียนศีรษะ กิน", "เวียนศีรษะ", 64]
] as const)("keeps the per-dose marker with its amount after %s%s", (head, guard, reason, expected) => {
  const source = head + guard + "ครั้งละ 2 มล ทุก 6 ชั่วโมง ไม่เกิน 2 ครั้ง";
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(head ? 2 : 1);
    const row = rows[rows.length - 1];
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
    expect(row.asNeeded).toBe(true);
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).not.toContain("ครั้งละ");
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: expected, quantityKind: "maximum" });
  }
});

it("preserves an incomplete per-dose marker without inventing a quantity", () => {
  const parsed = parseSig("ถ้าเวียนศีรษะ ครั้งละ");
  expect(parsed.meta.leftoverText).toContain("ครั้งละ");
  const rows = parsed.meta.canonical.course!.stages[0].administrations;
  expect(rows[0].amounts).toBeUndefined();
  expect(() => calculateTotalUnits({ ...query, dosage: parsed.fhir })).toThrow(expect.objectContaining({ code: "missing-dose" }));
});

it("keeps each completed recipient's own weekday when a third scoped administration joins", () => {
  const source = "Take 1 mL at 8 am. Hold 1 mL on Tuesday. Take 2 mL at 9 am. Hold 2 mL on Thursday. Take 3 mL at 10 am. Hold 3 mL on Friday";
  for (const dosage of forms(source)) {
    const quantities = importCanonicalCourse(dosage).stages.flatMap(stage =>
      stage.administrations.map(row => row.amounts?.[0]?.quantity?.value));
    expect(quantities).toEqual([1, 2, 3]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(36);
    const due = nextDueDoses(dosage, { ...query, limit: 40 }).filter(t => t < "2027-01-11");
    expect(due).toHaveLength(18);
    for (const excluded of ["2027-01-05T08:", "2027-01-07T09:", "2027-01-08T10:"])
      expect(due.some(t => t.startsWith(excluded))).toBe(false);
  }
});

it.each(["5", "2"])("keeps an adjacent Friday hold on the configured %s lune amount", amount => {
  const source = "Take 5 mL at 8 am and 9 pm withhold " + amount + " lune at 9 pm on Friday.";
  const unitMap = { lune: "mL" };
  for (const dosage of forms(source, { unitMap })) {
    const due = nextDueDoses(dosage, query);
    expect(due).toContain("2027-01-08T08:00:00+00:00");
    expect(due.includes("2027-01-08T21:00:00+00:00")).toBe(amount !== "5");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(amount === "5" ? 65 : 70);
  }
  for (const dosage of forms(source, { unitMap, instructionConceptMap: {
    lune: { role: AdviceArgumentRole.Object, code: "sweets", display: "sweets" }
  } })) {
    expect(nextDueDoses(dosage, query)).toContain("2027-01-08T21:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(70);
  }
});

it.each([["5 mL. Friday at 9 pm.", 65], ["2 mL at 9 pm.", 70]] as const)("uses the configured withholding sense for %s", (tail, total) => {
  const bypassx = { ...getMedicationInstructionAction("avoid")!, code: "bypassx", i18n: { en: "bypassx" } };
  const source = en + "Bypassx " + tail;
  for (const dosage of forms(source, { instructionActionMap: { bypassx } })) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toHaveLength(1);
    const due = nextDueDoses(dosage, query);
    expect(due).toContain("2027-01-08T08:00:00+00:00");
    expect(due.includes("2027-01-08T21:00:00+00:00")).toBe(total === 70);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
  }
});
