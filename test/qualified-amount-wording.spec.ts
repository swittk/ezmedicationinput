import { expect, it } from "vitest";
import { AdviceArgumentRole, EventTiming, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const note = "as routine + 1 dose if not sleepy";
const base = "1 tab po bid, 2 tabs po prn insomnia hs";
const th = "1 เม็ด วันละ 2 ครั้ง, 2 เม็ด";
const options = { instructionConceptMap: { "clinic bell": { display: "Clinic bell", aliases: ["wardbell"],
  role: AdviceArgumentRole.Time, code: "WARD_HS", eventTiming: EventTiming["Before Sleep"] } } };

it.each([
  base + " (2 tablets " + note + " at bedtime)",
  "1 tab po bid, 2 tabs po hs prn insomnia (2 tabs " + note + " hs)",
  base + " (2 tablets " + note + " at wardbell)",
  th + " เมื่อจำเป็น ก่อนนอน (2 เม็ด " + note + " ก่อนนอน)",
  th + " ก่อนนอน เมื่อจำเป็น (2 เม็ด " + note + " ก่อนนอน)"
])("retains one qualified PRN with the same authored amount and time: %s", text => {
  const p = parseSig(text, options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations;
    expect(rows.map(m => [m.amounts?.[0].quantity?.value, !!m.asNeeded])).toEqual([[1, false], [2, true]]);
    expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(rows[1].additionalInstructions?.map(n => n.text)).toEqual([note]);
  }
});

it.each([
  ["2 caps", "at bedtime", "cap", "HS"],
  ["2 tabs", "in the morning", "tab", "MORN"]
])("keeps a different quantity unit or time independent: %s %s", (quantity, event, unit, anchor) => {
  const p = parseSig(base + " (" + quantity + " " + note + " " + event + ")");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations;
    expect(rows.map(m => [m.amounts?.[0].quantity?.value, !!m.asNeeded])).toEqual([[1, false], [2, true], [2, false]]);
    expect(rows[2].amounts?.[0].quantity?.unit).toBe(unit);
    expect(rows[2].schedule?.recurrence?.anchors).toEqual([anchor]);
    expect(rows[2].additionalInstructions?.map(n => n.text)).toEqual([note]);
  }
});

it("keeps the two medication owners in each complete sentence, including a different restated unit", () => {
  const same = base + " (2 tablets " + note + " hs).";
  const other = base + " (2 capsules " + note + " hs).";
  const parsed = parseSig(same + " " + other);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const rows: typeof stages[number]["administrations"] = [];
    for (const stage of stages) rows.push(...stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity?.value, row.amounts?.[0].quantity?.unit, !!row.asNeeded,
      row.additionalInstructions?.some(i => i.text === note) ?? false])).toEqual([
      [1, "tab", false, false], [2, "tab", true, true],
      [1, "tab", false, false], [2, "tab", true, false], [2, "cap", false, true]
    ]);
  }
});

it.each([
  [base, "take 2 tablets", "at bedtime"],
  [th + " เมื่อจำเป็น ก่อนนอน", "กิน 2 เม็ด", "ก่อนนอน"],
  [base, "take 2 tabs", "at wardbell"]
])("keeps an explicitly headed amount independent even with matching bedtime and wording: %s (%s … %s)",
  (preceding, action, time) => {
    const parsed = parseSig(preceding + " (" + action + " " + note + " " + time + ")", options);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const { administrations } = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0];
      expect(administrations.map(m => [m.amounts?.[0].quantity?.value, m.amounts?.[0].quantity?.unit, !!m.asNeeded,
        m.additionalInstructions?.map(i => i.text) ?? []])).toEqual([
        [1, "tab", false, []], [2, "tab", true, []], [2, "tab", false, [note]]
      ]);
      expect(administrations[0].schedule?.recurrence?.frequency).toBe(2);
      for (const m of administrations.slice(1)) expect(m.schedule?.recurrence?.anchors).toEqual(["HS"]);
    }
  });

it("does not interpret a prohibited headed amount as a third positive dose", () => {
  const parsed = parseSig(base + " (do not take 2 tablets " + note + " at bedtime)");
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations;
    expect(rows.map(m => [m.amounts?.[0].quantity?.value, !!m.asNeeded])).toEqual([[1, false], [2, true]]);
  }
  expect(parsed.longText).toMatch(/do not take 2 tablets/i);
});
