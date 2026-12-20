import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const options: ParseOptions = {
  instructionConceptMap: { "station round": {code: "round", display: "station round", role: AdviceArgumentRole.Activity,
    coding: {system: "urn:clinic:activities", code: "round"}} },
  siteCodeMap: { "unit 30 minutes": {coding: {system: "urn:clinic:sites", code: "whole"}} }
};
const query = {orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2};
it.each([
  ["Apply 1 g to skin 30 minutes before station round.", 1, "181469002", "before", "round", 30, undefined],
  ["หยอด 2 หยด ในตาขวา 30 นาที หลังอาบน้ำ", 2, "1290032005", "after", "showering", 30, undefined],
  ["Apply 1 g to skin within 30 minutes after bathing BID.", 1, "181469002", "after", "129002005", undefined, 30],
  ["Apply 1 g to unit 30 minutes after bathing.", 1, "whole", "after", "129002005", undefined, undefined]
] as const)("distinguishes the measured Activity from the selected location: %s", (text, amount, siteCode, relation, activity, offset, max) => {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(original));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts[0].quantity?.value).toBe(amount);
    expect(rows[0].target?.coding?.[0].code).toBe(siteCode);
    const slot = rows[0].schedule?.recurrence?.activityTiming;
    expect(slot).toHaveLength(1);
    expect(slot![0]).toMatchObject({relation, activity: {coding: {code: activity}}});
    expect(slot![0].offset).toBe(offset);
    expect(slot![0].offsetMax).toBe(max);
    expect(nextDueDoses(wire, query)).toEqual([]);
  }
});
it("does not invent a named Activity or firing time for unregistered text", () => {
  const parsed = parseSig("Apply 1 g to skin 30 minutes before quorvexa.", options);
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(original));
    for (const row of importCanonicalCourse(wire).stages.flatMap(s => s.administrations))
      expect(row.schedule?.recurrence?.activityTiming).toBeUndefined();
    expect(nextDueDoses(wire, query)).toEqual([]);
  }
});

const apply = "Apply 1 g to skin 30 minutes before station round";
const instill = "Instill 2 drops in the right eye within 15 minutes after bathing";
const noon = "Take 3 tablets at noon";
const skin = [1, "181469002", "before", "round", 30, undefined, undefined];
const eye = [2, "1290032005", "after", "129002005", undefined, 15, undefined];
const oral = [3, undefined, undefined, undefined, undefined, undefined, "NOON"];
it.each([
  [apply + ". " + instill + ".", [skin, eye], []],
  [instill + ". " + apply + ".", [eye, skin], []],
  [apply + ". " + instill + ". " + noon + ".", [skin, eye, oral], ["2027-01-01T12:00:00+00:00"]],
  [noon + ". " + instill + ". " + apply + ".", [oral, eye, skin], ["2027-01-01T12:00:00+00:00"]],
  ["หยอด 2 หยด ในตาขวา 30 นาที หลังอาบน้ำ. รับประทาน 1 เม็ดตอนเที่ยง.", [
    [2, "1290032005", "after", "showering", 30, undefined, undefined], [1, undefined, undefined, undefined, undefined, undefined, "NOON"]
  ], ["2027-01-01T12:00:00+00:00"]],
  [apply + ". Take 2 tablets.", [skin, [2, undefined, undefined, undefined, undefined, undefined, undefined]], []],
  [apply + ". Take 2 tablets. " + instill + ".", [skin, [2, undefined, undefined, undefined, undefined, undefined, undefined], eye], []],
  ["หยอด 2 หยด ในตาขวา 30 นาที หลังอาบน้ำ. รับประทาน 1 เม็ด.", [
    [2, "1290032005", "after", "showering", 30, undefined, undefined], [1, undefined, undefined, undefined, undefined, undefined, undefined]
  ], []]
] as const)("keeps each independently measured Activity and clock on its own administration: %s", (text, expected, due) => {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(original));
    const members = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    const rows = members.map(row => {
      const recurrence = row.schedule?.recurrence;
      const activity = recurrence?.activityTiming?.[0];
      return [row.amounts[0]?.quantity?.value, row.target?.coding?.[0]?.code, activity?.relation, activity?.activity?.coding?.code,
        activity?.offset, activity?.offsetMax, recurrence?.anchors?.[0]];
    });
    expect(rows).toEqual(expected);
    expect(nextDueDoses(wire, {...query, limit: 1})).toEqual(due);
  }
});
it("retains a following condition rather than admitting an unconditional noon dose", () => {
  const parsed = parseSig(apply + ". " + noon + " if dizzy.", options);
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(original))).stages.flatMap(s => s.administrations);
    const timed = rows.find(row => row.amounts?.[0]?.quantity?.value === 3);
    expect(timed?.asNeeded).toBe(true);
  }
});
