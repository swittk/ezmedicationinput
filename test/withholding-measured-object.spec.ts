import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function forms(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.leftoverText?.trim() || "").toBe("");
  expect(p.fhirNext.renderedInstruction).toBe(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

it.each([
  "Take 5 mL at 8 am and 9 pm. Avoid 5 mL on Friday.",
  "กิน 5 มล เวลา 08:00 และ 21:00 น. งด 5 มล วันศุกร์"
])("uses an exact weekday and scalar on the avoidance head in %s", source => {
  for (const dosage of forms(source)) {
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 60, unit: "mL" });
    expect(nextDueDoses(dosage, query).slice(0, 2)).toEqual([
      "2027-01-02T08:00:00+00:00", "2027-01-02T21:00:00+00:00"
    ]);
  }
});

it.each([
  "Take 5 mL at 8 am and 9 pm. Avoid 5 mL on Friday if dizzy.",
  "กิน 5 มล เวลา 08:00 และ 21:00 น. งด 5 มล ในวันศุกร์ ถ้าเวียนศีรษะ"
])("retains the guarded measured weekday in %s", source => {
  for (const dosage of forms(source)) {
    const [row] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(row.conditionTarget).toMatchObject({ dose: { value: 5, unit: "mL" },
      condition: { kind: "not", condition: { kind: "state" } }, excludedWeekdays: ["fri"] });
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: () => true }).totalUnits).toBe(70);
  }
});

it.each(["Avoid", "Hold", "Withhold", "Do not take"])("keeps a provider's counted object independent of %s", head => {
  const prefix = "Take 5 mL at 8 am and 9 pm. " + head + " 5 lune ";
  const unitMap = { lune: "mL" };
  const options = { unitMap, instructionConceptMap: {
    lune: { role: AdviceArgumentRole.Object, code: "sweets", display: "sweets" }
  } };
  for (const dosage of forms(prefix + "on Friday.", { unitMap })) {
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(60);
  }
  for (const suffix of ["on Friday.", "on Friday at 9 pm.", "on Friday before 9.", "on Friday if dizzy."]) {
    for (const dosage of forms(prefix + suffix, options)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].conditionTarget).toBeUndefined();
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70, unit: "mL" });
      expect(nextDueDoses(dosage, query)[0]).toBe("2027-01-01T08:00:00+00:00");
    }
  }
});

it.each([
  "Hold 5 mL of honey daily.",
  "Withhold 5 mL of lemon juice every 6 hours.",
  "Skip 5 mL of Fablephen daily.",
  "Avoid 5 mL of honey daily.",
  "งด 5 มล ลูนา ทุก 6 ชั่วโมง.",
  "งดยา 5 มล น้ำผึ้ง ทุกวัน."
])("binds both the measure and cadence to %s", source => {
  for (const dosage of forms(source)) {
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    const args = member.syntax?.instructionGraph?.actions[0]?.args;
    expect(args?.find(a => a.role === "object")?.quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(args?.some(a => a.role === "time")).toBe(true);
    expect(member.amounts?.length ?? 0).toBe(0);
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "missing-dose" }));
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/\b(?:use|take)\b/i);
  }
});

it.each([
  "Hold 5 mL of honey from 8 pm to 10 pm.",
  "Avoid 5 mL of honey every 6 hours.",
  "Withhold 5 mL of Fablephen daily.",
  "Skip 5 mL of cherry syrup if dizzy.",
  "งด 5 มล ของน้ำผึ้ง ตั้งแต่เวลา 20:00 ถึง 22:00 น."
])("never lends the measure of %s to the standing order", warning => {
  for (const dosage of forms("Take 5 mL at 8 am and 9 pm. " + warning)) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(members[0].conditionTarget).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70, unit: "mL" });
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T21:00:00+00:00",
      "2027-01-02T08:00:00+00:00", "2027-01-02T21:00:00+00:00"
    ]);
  }
});

it("preserves a complete provider name and an independent positive dose", () => {
  const options = { instructionConceptMap: {
    "5 mL of honey": { role: AdviceArgumentRole.Object, code: "nectar", display: "nectar" }
  } };
  for (const dosage of forms("Hold 5 mL of honey twice daily.", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args?.[0].conceptId).toBe("nectar");
    expect(args?.[0].quantity).toBeUndefined();
    expect(args?.[1]?.text).toBe("twice daily");
    expect(nextDueDoses(dosage, query)).toEqual([]);
  }
  for (const dosage of forms("Hold 5 mL of honey and take 1 tablet daily.", options))
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 7, unit: "tab" });
});

it("allows a registered measure on an unknown noun", () => {
  for (const dosage of forms("Avoid 5 lune of nectar twice daily.", { unitMap: { lune: "mL" } })) {
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args[0])
      .toMatchObject({ role: "object", quantity: { value: 5, unit: "mL" } });
  }
});

it.each([
  "Avoid 5 cookies daily.",
  "Withhold 5 lune daily.",
  "Hold 5 servings of fruit daily.",
  "Skip 5 cookies at 9 pm on Friday.",
  "งด 5 ลูนา ทุกวัน",
  "งดยา 5 คุกกี้ ทุกวัน"
])("keeps the count inside the complete warning in %s", warning => {
  for (const dosage of forms("Take 5 mL at 8 am and 9 pm. " + warning)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    const args = rows[0].syntax?.instructionGraph?.actions[0].args;
    expect(args?.some(a => a.role === AdviceArgumentRole.Object && a.text.startsWith("5 "))).toBe(true);
    expect(args?.some(a => a.role === AdviceArgumentRole.Time)).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70, unit: "mL" });
  }
});

it.each(["Hold 5 cookies daily.", "Skip 5 lune daily.", "งดยา 5 ลูนา ทุกวัน"])(
  "keeps the cadence on a standalone counted warning in %s", warning => {
    for (const dosage of forms(warning)) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.amounts?.length ?? 0).toBe(0);
      expect(row.syntax?.instructionGraph?.actions[0].args.some(a => a.role === AdviceArgumentRole.Time)).toBe(true);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "missing-dose" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/\buse\b/i);
    }
  });

it.each([
  ["Withhold 5 mL before 9 pm.", "before", "21:00:00"],
  ["Withhold 5 mL after 8 am.", "after", "08:00:00"],
  ["Withhold 2 mL before 9 pm.", "before", "21:00:00"]
])("retains the local clock on the warning in %s", (warning, relation, clock) => {
  for (const dosage of forms("Take 5 mL at 8 am and 9 pm. " + warning)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(rows[0].conditionTarget).toBeUndefined();
    const action = rows[0].syntax?.instructionGraph?.actions[0];
    expect(action?.args).toContainEqual(expect.objectContaining({ role: "time", relation, normalized: clock }));
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(relation + " " + clock.slice(0, 5));
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70, unit: "mL" });
    expect(nextDueDoses(dosage, query).slice(0, 2)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T21:00:00+00:00"]);
  }
});

it.each([
  ["Take 5 mL at 8 am and 9 pm. Withhold 5 mL before 9 mL.", "9 mL"],
  ["Take 5 mL at 8 am and 9 pm. Avoid 5 mL before 9 mL if dizzy.", "9 mL"],
  ["Take 5 mL at 8 am and 9 pm. Hold 5 mL before 9 mL of honey.", "9 mL of honey"],
  ["Take 5 mL at 8 am and 9 pm. Withhold 5 mL before 9 mL or 10 mL.", "9 mL or 10 mL"],
  ["กิน 5 มล เวลา 08:00 และ 21:00 น. งด 5 มล ก่อน 9 มล", "9 มล"],
  ["กิน 5 มล เวลา 08:00 และ 21:00 น. งดยา 5 มล ก่อน 9 มล ถ้าเวียนศีรษะ", "9 มล"]
])("keeps the governed measure inside its warning in %s", (source, text) => {
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const amounts = rows.flatMap(row => row.amounts ?? []);
    expect(amounts.map(amount => amount.quantity)).toEqual([expect.objectContaining({ value: 5, unit: "mL" })]);
    const warnings = rows.flatMap(row => row.syntax?.instructionGraph ?? []);
    const owners = warnings.flatMap(graph => graph.actions.filter(action => action.args.some(
      arg => arg.role === "activity" && arg.relation === "before" && arg.text === text)));
    expect(owners).toHaveLength(1);
    expect(owners[0].args).toContainEqual(expect.objectContaining({ role: "object" }));
    if (source.includes("if dizzy") || source.includes("ถ้า"))
      expect(warnings.some(graph => graph.relations?.some(edge => edge.kind === "if" &&
        graph.actions[edge.toActionIndex!] === owners[0]))).toBe(true);
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T21:00:00+00:00",
      "2027-01-02T08:00:00+00:00", "2027-01-02T21:00:00+00:00"
    ]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(text.toLowerCase());
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70, unit: "mL" });
  }
});

it("keeps a registered governed object and its label when the same noun is a configured unit", () => {
  const source = "Take 5 mL at 8 am and 9 pm. Withhold 5 mL before 9 lune.";
  const unitMap = { lune: "mL" };
  for (const dosage of forms(source, { unitMap, instructionConceptMap: {
    "9 lune": { role: AdviceArgumentRole.Object, code: "sweets", display: "sweets" }
  } })) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "5 mL" },
      { role: "object", relation: "before", conceptId: "sweets", text: "9 lune" }
    ]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("before sweets");
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 70, unit: "mL" });
  }
});

it.each([
  ["Skip 7 peaches every 12 hours.", "7 peaches", "every 12 hours", undefined],
  ["งดยา 3 แอปเปิ้ล ทุกวัน", "3 แอปเปิ้ล", "ทุกวัน", undefined],
  ["Withhold 4 cavo twice daily.", "4 cavo", "twice daily", "custom-snack"]
] as const)("keeps the selected Object and its recurrence on the same advice: %s", (source, object, time, code) => {
  const options = code ? { unitMap: { cavo: "mL" }, instructionConceptMap: {
    "4 cavo": { role: AdviceArgumentRole.Object, code, display: "local food" }
  } } : undefined;
  for (const dosage of forms("Take 5 mL at 8 am and 9 pm. " + source, options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const owner = rows[0].syntax?.instructionGraph?.actions;
    expect(owner).toHaveLength(1);
    expect(owner?.[0].args).toMatchObject([
      { role: AdviceArgumentRole.Object, text: object, ...(code && { conceptId: code }) },
      { role: AdviceArgumentRole.Time, text: time }
    ]);
    expect(rows[0].conditionTarget).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(70);
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T21:00:00+00:00",
      "2027-01-02T08:00:00+00:00", "2027-01-02T21:00:00+00:00"
    ]);
  }
});

it("still excludes the matching medication quantity on the authored weekday", () => {
  for (const dosage of forms("Take 5 mL at 8 am and 9 pm. Withhold 5 mL on Friday.")) {
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(60);
    expect(nextDueDoses(dosage, query)[0]).toBe("2027-01-02T08:00:00+00:00");
  }
});

it.each(["en", "th"] as const)("keeps each %s directional warning on its own two-clock program", locale => {
  const pairs = [
    ["06:00", "14:00", "15:30", "before"],
    ["07:00", "15:00", "16:30", "after"],
    ["08:00", "16:00", "17:30", "before"]
  ] as const;
  const warnings = pairs.map(([, , boundary, relation], i) => locale === "en"
    ? "Withhold " + (i + 2) + " mL " + relation + " " + boundary
    : "งดยา " + (i + 2) + " มล " + (relation === "before" ? "ก่อน " : "หลัง ") + boundary);
  const source = pairs.map(([morning, evening], i) => (locale === "en"
    ? "Take " + (i + 1) + " mL at " + morning + " and " + evening
    : "กิน " + (i + 1) + " มล เวลา " + morning + " และ " + evening) + ". " + warnings[i]).join(". ") + ".";
  const run = { ...query, durationValue: 2, limit: 20 };
  for (const dosage of forms(source, { locale })) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(pairs.length);
    for (let i = 0; i < rows.length; i++) {
      const [morning, evening, boundary, relation] = pairs[i];
      expect(rows[i].amounts?.[0]?.quantity).toMatchObject({ value: i + 1, unit: "mL" });
      expect(rows[i].schedule?.recurrence?.clocks).toEqual([morning + ":00", evening + ":00"]);
      expect(rows[i].conditionTarget).toBeUndefined();
      const actions = rows[i].syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(1);
      expect(actions?.[0].sourceText).toBe(warnings[i]);
      expect(actions?.[0].args).toContainEqual(expect.objectContaining({
        role: "time", relation, normalized: boundary + ":00"
      }));
    }
    expect(calculateTotalUnits({ ...run, dosage })).toMatchObject({ totalUnits: 24, unit: "mL" });
    expect(nextDueDoses(dosage, run).filter(time => time.slice(0, 10) < "2027-01-03")).toHaveLength(12);
  }
});
