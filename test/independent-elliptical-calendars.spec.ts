import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, getInstructionActionLocaleAdapter,
  importCanonicalCourse, nextDueDoses, parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

const course = "Take 1 tablet every morning on Monday or Friday and 2 tablets every evening on Tuesday or Thursday";
const start = "2027-01-04T00:00:00Z";

function independentCalendars(bounded: boolean) {
  const source = course + (bounded ? " for 2 weeks. Hold the morning dose if dizzy." : "");
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.meta.canonical.course?.instruction).toBe(source);
  for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(m => [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.dayOfWeek])).toEqual([
      [1, ["MORN"], ["mon"]], [1, ["MORN"], ["fri"]], [2, ["EVE"], ["tue"]], [2, ["EVE"], ["thu"]]
    ]);
    const choices = rows.map(m => m.choice!);
    expect(choices[0].groupId).toBe(choices[1].groupId);
    expect(choices[2].groupId).toBe(choices[3].groupId);
    expect(choices[0].groupId).not.toBe(choices[2].groupId);
    for (const i of [0, 1]) for (const j of [2, 3]) for (const dizzy of bounded ? [true, false] : [false]) {
      const query = {
        orderedAt: start, from: start, timeZone: "UTC", limit: 10,
        eventClock: { MORN: "08:00", EVE: "18:00" },
        alternativeChoices: { [choices[i].groupId]: choices[i].branchId, [choices[j].groupId]: choices[j].branchId },
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy })
      };
      const times: string[] = [];
      for (const offset of [0, 7]) {
        const am = new Date(Date.UTC(2027, 0, offset + (i ? 8 : 4), 8)).toISOString();
        const pm = new Date(Date.UTC(2027, 0, offset + (j === 2 ? 5 : 7), 18)).toISOString();
        if (!dizzy) times.push(am);
        times.push(pm);
      }
      times.sort();
      const due = nextDueDoses(dosage, query).map(t => new Date(t).toISOString());
      expect(bounded ? due : due.slice(0, 4)).toEqual(times);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(dizzy ? 4 : 6);
    }
  }
}

it("selects the morning and evening calendars independently under a shared duration and morning hold", () =>
  independentCalendars(true));

it("keeps both choices with a registered action adapter", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({ ...original });
  try {
    independentCalendars(false);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps the first scheduled site outside the second site’s alternatives", () => {
  const p = parseSig("Apply 1 g to the wound every morning on Monday and Friday and " +
    "apply 2 g to the scalp every evening on Tuesday or Thursday for 2 weeks");
  const members = p.meta.canonical.course!.stages[0].administrations;
  expect(members.map(m => [m.target?.text, m.amounts?.[0]?.quantity?.value,
    m.schedule?.recurrence?.dayOfWeek, !!m.choice])).toEqual([
    ["wound", 1, ["mon", "fri"], false], ["scalp", 2, ["tue"], true], ["scalp", 2, ["thu"], true]
  ]);
});
