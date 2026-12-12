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

it("keeps the weekday list on the measured alternative selected by the hold", () => {
  const source = "Take 2 tablets in the morning on Monday and Friday or 1 tablet at noon on Wednesday " +
    "or 1 tablet at bedtime on Saturday for 2 weeks. Hold the morning dose if dizzy.";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => [m.amounts?.[0].quantity?.value, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.dayOfWeek])).toEqual([
      [2, ["MORN"], ["mon", "fri"]], [1, ["NOON"], ["wed"]], [1, ["HS"], ["sat"]]
    ]);
    expect(new Set(members.map(m => m.choice!.groupId)).size).toBe(1);
    expect(new Set(members.map(m => m.choice!.branchId)).size).toBe(3);
    for (const [i, m] of members.entries()) for (const dizzy of [false, true]) {
      const query = {
        orderedAt: start, from: start, timeZone: "UTC", limit: 16,
        eventClock: { MORN: "08:00", NOON: "12:00", HS: "21:00" },
        alternativeChoices: { [m.choice!.groupId]: m.choice!.branchId },
        evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(c, { dizzy })
      };
      expect(nextDueDoses(dosage, query)).toHaveLength(i ? 2 : dizzy ? 0 : 4);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(i ? 2 : dizzy ? 0 : 8);
    }
  }
});

it("uses each measured anchor once when a meal also has an accompaniment reading", () => {
  const parsed = parseSig("Take 2 tablets in the morning with food or take 1 tablet at noon with food " +
    "or take 1 tablet at bedtime with food or take 2 tablets every evening with food " +
    "for 2 weeks. Hold the morning dose if dizzy.", { locale: "en" });
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(m => [m.amounts?.[0].quantity?.value, m.schedule?.recurrence?.anchors])).toEqual([
      [2, ["MORN"]], [1, ["NOON"]], [1, ["HS"]], [2, ["EVE"]]
    ]);
    expect(new Set(rows.map(m => m.choice!.groupId)).size).toBe(1);
    expect(new Set(rows.map(m => m.choice!.branchId)).size).toBe(4);
    for (const [i, row] of rows.entries()) for (const dizzy of [false, true]) {
      const query = {
        dosage, from: start, orderedAt: start, timeZone: "UTC",
        eventClock: { MORN: "08:00", NOON: "12:00", HS: "21:00", EVE: "18:00" },
        alternativeChoices: { [row.choice!.groupId]: row.choice!.branchId },
        durationValue: 14, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(c, { dizzy })
      };
      expect(calculateTotalUnits(query).totalUnits).toBe([dizzy ? 0 : 28, 14, 14, 28][i]);
    }
  }
});

it("preserves the common duration and all eye choices before an unparsed qualification", () => {
  const p = parseSig("Instill 1 drop in the right eye every morning or 2 drops in the left eye at bedtime " +
    "or 1 drop in both eyes at noon for 2 weeks until reassessment", { locale: "en" });
  expect(p.meta.leftoverText).toBe("until reassessment");
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => [m.amounts?.[0].quantity?.value, m.target?.text, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.courseLength?.value])).toEqual([
      [1, "right eye", ["MORN"], 2], [2, "left eye", ["HS"], 2], [1, "both eyes", ["NOON"], 2]
    ]);
    expect(new Set(members.map(m => m.choice!.groupId)).size).toBe(1);
    expect(new Set(members.map(m => m.choice!.branchId)).size).toBe(3);
    for (const [i, m] of members.entries()) {
      const query = {
        orderedAt: start, from: start, timeZone: "UTC", limit: 16,
        eventClock: { MORN: "08:00", NOON: "12:00", HS: "21:00" },
        alternativeChoices: { [m.choice!.groupId]: m.choice!.branchId }
      };
      expect(nextDueDoses(dosage, query)).toHaveLength(14);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(i ? 28 : 14);
    }
  }
});

it("keeps the topical PRN and bedtime on their own target across opaque material", () => {
  const p = parseSig("Apply 1 mL to the wound twice daily or apply 2 mL to the scalp at bedtime " +
    "(per clinic plan) if needed", { locale: "en" });
  expect(p.meta.leftoverText).toContain("clinic");
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(stages.map(s => s.administrations.map(m => [m.amounts?.[0].quantity?.value, m.target?.text,
      m.schedule?.recurrence?.frequency, m.schedule?.recurrence?.anchors, !!m.asNeeded]))).toEqual([
      [[1, "wound", 2, undefined, false], [2, "scalp", undefined, ["HS"], true]]
    ]);
  }
});
