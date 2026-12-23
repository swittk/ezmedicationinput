import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const doseCases = [
  ["en", "Shake bottle before use; take 5 mL twice daily.", "shake", "before", 5, "mL", 2],
  ["en", "Shake well before use; take 5 mL twice daily.", "shake", "before", 5, "mL", 2],
  ["en", "Open bottle before use; take 5 mL once daily.", "open", "before", 5, "mL", 1],
  ["en", "Shake bottle after use; take 1 tablet once daily.", "shake", "after", 1, "tab", 1],
  ["th", "เขย่าขวดก่อนใช้; รับประทาน 5 มล. วันละ 2 ครั้ง", "shake", "before", 5, "mL", 2],
  // The same two statements are complete without a connector between them.
  ["en", "Shake bottle before use take 5 mL twice daily", "shake", "before", 5, "mL", 2],
  ["en", "Shake well before use take 5 mL twice daily", "shake", "before", 5, "mL", 2],
  ["en", "Wash hands before use take 1 tablet once daily", "wash", "before", 1, "tab", 1],
  ["th", "เขย่าขวดก่อนใช้ รับประทาน 5 มล. วันละ 2 ครั้ง", "shake", "before", 5, "mL", 2],
  ["th", "ล้างมือก่อนใช้ รับประทาน 1 เม็ด วันละครั้ง", "wash", "before", 1, "tab", 1],
] as const;

it.each(doseCases)("keeps the timed preparation and the following dose separate: %s %s",
  (locale, source, lemma, relation, value, unit, frequency) => {
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const rows = importCanonicalCourse(structuredClone(input)).stages.flatMap(stage => stage.administrations);
      const dosed = rows.filter(row => row.amounts?.length);
      expect(dosed).toHaveLength(1);
      expect(dosed[0].amounts).toHaveLength(1);
      expect(dosed[0].amounts[0].quantity).toMatchObject({ value, unit });
      expect(dosed[0].schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.lemma === lemma);
      expect(actions).toHaveLength(1);
      // "Before use" times the preparation. It is not a second dose time.
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "activity", relation }));
      expect(rows.flatMap(row => row.schedule?.when ?? [])).toEqual([]);
    }
  });

it("orders only the medication dose after its preparation", () => {
  const parsed = parseSig("Shake bottle before use; take 5 mL twice daily.");
  const due = nextDueDoses(structuredClone(parsed.fhir), {
    from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4
  });
  expect(due).toHaveLength(4);
  expect(new Set(due.map(value => value.slice(0, 10))).size).toBe(2);
});

it("leaves a later statement's own time with that statement", () => {
  const parsed = parseSig("Shake bottle before use; instill one drop in left eye at bedtime.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const rows = importCanonicalCourse(structuredClone(parsed.fhir)).stages.flatMap(stage => stage.administrations);
  const dosed = rows.filter(row => row.amounts?.length);
  expect(dosed).toHaveLength(1);
  const shake = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(action => action.predicate.lemma === "shake")!;
  expect(shake.args.filter(argument => argument.role === "activity").map(argument => argument.text)).toEqual(["use"]);
  expect(formatSig(parsed.fhir, "long", { locale: "en" })).toMatch(/Shake bottle before use.*1 drop.*bedtime.*left eye/);
});

it.each([
  ["en", "Rinse thoroughly with water. Shake well after use.", ["rinse", "shake"]],
  ["en", "Rinse thoroughly with water; shake well before use.", ["rinse", "shake"]],
  ["en", "Rinse thoroughly with water. Wash hands after use.", undefined],
  ["en", "Rinse gently with water; wash hands before use.", undefined],
  ["th", "ล้างให้ทั่วด้วยน้ำ. ล้างมือก่อนใช้.", undefined],
] as const)("gives a suggestion for an action with its own manner and material: %s %s", (locale, source, lemmas) => {
  const parsed = parseSig(source, { locale });
  const actions = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
  // The later statement's use never becomes an argument of the rinsing.
  expect(actions.filter(action => action.predicate.lemma === "rinse")
    .flatMap(action => action.args).some(argument => argument.role === "activity")).toBe(false);
  if (lemmas) {
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(actions.map(action => action.predicate.lemma)).toEqual(lemmas);
  }
  expect(parsed.items.flatMap(item => item.fhir.doseAndRate ?? [])).toEqual([]);
});

it.each([
  ["en", "Shake bottle take 5 mL twice daily", "shake"],
  ["en", "Clean wound apply 1 g twice daily", "clean"],
  ["th", "เขย่าขวด รับประทาน 5 มล. วันละ 2 ครั้ง", "shake"],
  ["th", "บ้วนปาก รับประทาน 5 มล. วันละ 2 ครั้ง", "rinse_mouth"],
] as const)("keeps an untimed preparation before an adjacent measured command: %s %s", (locale, source, lemma) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.items.map(item => item.meta.leftoverText).filter(Boolean)).toEqual([]);
  for (const input of [parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(input)).stages.flatMap(stage => stage.administrations);
    const dosed = rows.filter(row => row.amounts?.length);
    expect(dosed).toHaveLength(1);
    expect(dosed[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const undosed = rows.filter(row => !row.amounts?.length);
    expect(undosed.every(row => !row.schedule?.recurrence)).toBe(true);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).map(action => action.predicate.lemma)).toContain(lemma);
  }
});

it.each([
  ["Shake bottle before taking 5 mL twice daily", 1],
  ["Dissolve 1 tablet in water drink twice daily", 1],
  ["Shake bottle and take 5 mL twice daily", 1],
] as const)("does not split a preparation that already governs the administration: %s", (source, items) => {
  const parsed = parseSig(source);
  expect(parsed.items).toHaveLength(items);
  expect(parsed.meta.leftoverText).toBeFalsy();
});

it.each([
  ["Shake bottle before meals.", "Shake bottle before food.", "เขย่าขวดก่อนอาหาร."],
  ["Shake bottle with water.", "Shake bottle with water.", "เขย่าขวดด้วยน้ำ."],
  ["Shake bottle before use.", "Shake bottle before use.", "เขย่าขวดก่อนใช้."],
] as const)("states every authored argument of the preparation: %s", (source, english, thai) => {
  const parsed = parseSig(source);
  expect(formatSig(parsed.fhir, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
  expect(formatSig(parsed.fhir, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
});

it("does not turn a prohibited preparation into an ordinary step", () => {
  const parsed = parseSig("Do not shake bottle before use; take 5 mL twice daily.");
  expect(formatSig(parsed.fhir, "long", { locale: "en" })).toMatch(/do not shake/i);
  const actions = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
  expect(actions.filter(action => action.predicate.lemma === "shake").every(action => action.polarity === "negate")).toBe(true);
});

it.each([
  ["en", "Shake bottle take 5 mL twice daily then frobnicate the widget", "then frobnicate the widget"],
  ["th", "เขย่าขวด รับประทาน 5 มล. วันละ 2 ครั้ง แล้วกลั้นหายใจ 10 วินาที", "กลั้น"],
] as const)("still reports an unread tail after the adjacent command: %s %s", (locale, source, tail) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toContain(tail);
  const rows = importCanonicalCourse(structuredClone(parsed.fhirNext)).stages.flatMap(stage => stage.administrations);
  expect(rows.filter(row => row.amounts?.length).map(row => row.schedule?.recurrence)).toMatchObject([
    { frequency: 2, period: 1, periodUnit: "d" }
  ]);
});
