import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDoses, parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const weekdays = ["Take 2 tablets in the morning on Monday", "1 tablet at noon on Wednesday",
  "1 tablet at bedtime on Friday", "2 tablets in the evening on Sunday"];

function verifyCalendar(link: string, fronted = false) {
  const orders = weekdays.join(link);
  const source = fronted ? "For 2 weeks, " + orders : orders + " for 2 weeks";
  const p = parseSig(source + ". Hold the morning dose if dizzy.", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => [m.amounts?.[0].quantity?.value, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.dayOfWeek, m.schedule?.recurrence?.courseLength?.value])).toEqual([
      [2, ["MORN"], ["mon"], 2], [1, ["NOON"], ["wed"], 2],
      [1, ["HS"], ["fri"], 2], [2, ["EVE"], ["sun"], 2]
    ]);
    const choices = link === " or " ? members.map(m => ({ [m.choice!.groupId]: m.choice!.branchId })) : [{}];
    for (const [i, alternativeChoices] of choices.entries()) for (const dizzy of [false, true]) {
      const query = {
        from: start, orderedAt: start, timeZone: "UTC", limit: 16, alternativeChoices,
        eventClock: { MORN: "08:00", NOON: "12:00", HS: "21:00", EVE: "18:00" },
        evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(c, { dizzy })
      };
      const count = choices.length > 1 ? dizzy && !i ? 0 : 2 : dizzy ? 6 : 8;
      const total = choices.length > 1 ? [dizzy ? 0 : 4, 2, 2, 4][i] : dizzy ? 8 : 12;
      expect(nextDueDoses(dosage, query)).toHaveLength(count);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
    }
  }
}

it.each([" and ", " or "])("resolves a hold beyond a common course after %s", link => verifyCalendar(link));
it.each([" and ", " or "])("shares a fronted duration across %s before resolving a hold", link =>
  verifyCalendar(link, true));

it("keeps the guarded position under an observing Action adapter", () => {
  const original = getInstructionActionLocaleAdapter("en");
  const seen: string[] = [];
  registerInstructionActionLocaleAdapter({ ...original, applyPositiveModality(text, frame, modality) {
    if (frame.predicate.lemma === "hold") seen.push(text);
    return original.applyPositiveModality(text, frame, modality);
  } });
  try {
    verifyCalendar(" or ");
    verifyCalendar(" or ", true);
    expect(seen.some(text => text.includes("Hold the morning dose"))).toBe(true);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("leaves the next measured phase outside the initial alternatives", () => {
  const p = parseSig("Take 3 tablets in the morning or take 2 tablets at noon or take 1 tablet in the evening " +
    "for 2 days then take 1 tablet daily for 3 days", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(stages.map(s => s.administrations.map(m => [m.amounts?.[0].quantity?.value,
      m.schedule?.recurrence?.courseLength?.value, !!m.choice]))).toEqual([
      [[3, 2, true], [2, 2, true], [1, 2, true]], [[1, 3, false]]
    ]);
    expect(stages[1].administrations[0].schedule?.recurrence?.frequency).toBe(1);
  }
});
