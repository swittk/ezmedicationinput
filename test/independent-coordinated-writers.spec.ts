import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, getInstructionActionLocaleAdapter,
  importCanonicalCourse, nextDueDoses, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages
} from "../src";

function rows(source: string) {
  const result = parseSig(source, { locale: "en" });
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(s => s.administrations));
}

function checkEyes(link: string) {
  const text = ["Instill 1 drop in the right eye every morning", "instill 2 drops in the left eye at bedtime",
    "instill 1 drop in both eyes at noon"].join(" " + link + " ") + ". Hold the morning dose on Tuesday.";
  for (const members of rows(text)) {
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.amounts?.[0]?.quantity?.unit, m.target?.text,
      m.schedule?.recurrence?.anchors, m.excludedWeekdays ?? []])).toEqual([
      [1, "drop", "right eye", ["MORN"], ["tue"]],
      [2, "drop", "left eye", ["HS"], []],
      [1, "drop", "both eyes", ["NOON"], []]
    ]);
    expect(members[0].schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed", "thu", "fri", "sat", "sun"]);
    expect(members.slice(1).every(m => !m.schedule?.recurrence?.dayOfWeek?.length)).toBe(true);
    expect(members.map(m => m.additionalInstructions?.map(a => a.text) ?? [])).toEqual([
      ["Hold the morning dose on Tuesday"], [], []
    ]);
    if (link === "or") {
      expect(members.every(m => m.choice?.groupId && m.choice.groupId === members[0].choice?.groupId)).toBe(true);
      expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(3);
    } else expect(members.some(m => m.choice)).toBe(false);
  }
}

it.each(["and", "or"])("keeps the actual eye, amount and targeted weekday with %s", checkEyes);

it("retains independent sites and amounts when an Action adapter observes the hold", () => {
  const adapter = getInstructionActionLocaleAdapter("en");
  const seen: string[] = [];
  registerInstructionActionLocaleAdapter({ ...adapter, applyPositiveModality(text, frame, modality) {
    if (frame.predicate.lemma === "hold") seen.push(text);
    return adapter.applyPositiveModality(text, frame, modality);
  } });
  try {
    checkEyes("or");
    expect(seen).toContain("Hold the morning dose on Tuesday");
  } finally {
    registerInstructionActionLocaleAdapter(adapter);
  }
});

it("binds the indication to its own scheduled application", () => {
  for (const members of rows("Apply to the wound every morning or apply to the scalp at bedtime as needed " +
      "or apply to the arm at noon")) {
    expect(members.map(m => [m.target?.text, !!m.asNeeded, m.schedule?.recurrence?.anchors])).toEqual([
      ["wound", false, ["MORN"]], ["scalp", true, ["HS"]], ["arm", false, ["NOON"]]
    ]);
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(3);
  }
});

it("keeps two separately indicated amounts outside the fixed noon and morning administrations", () => {
  for (const members of rows("Take 1 tablet every morning and 2 tablets at bedtime as needed and " +
      "1 tablet at noon and 1 tablet every evening as needed")) {
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, !!m.asNeeded, m.schedule?.recurrence?.anchors])).toEqual([
      [1, false, ["MORN"]], [2, true, ["HS"]], [1, false, ["NOON"]], [1, true, ["EVE"]]
    ]);
  }
});

it.each([" or ", " and ", ", ", " "])("closes a measured Time at its own bound before %j", link => {
  const source = ["1 drop OD q2h x7d", "1 drop OS QID x1mo", "2 drops OU HS x3d", "1 drop OD BID x2d"].join(link);
  for (const members of rows(source)) {
    expect(members.map(m => [m.target?.text, m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.frequency,
      m.schedule?.recurrence?.anchors, m.schedule?.recurrence?.courseLength?.value])).toEqual([
      ["right eye", 1, undefined, undefined, 7], ["left eye", 1, 4, undefined, 1],
      ["both eyes", 2, undefined, ["HS"], 3], ["right eye", 1, 2, undefined, 2]
    ]);
    expect(members[0].schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
    if (link === " or ") expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(4);
    else expect(members.every(m => !m.choice)).toBe(true);
  }
});

it("closes a measured indication before an adjacent measured command", () => {
  for (const members of rows("Take 1 tablet every 6 hours as needed for pain " +
      "take 2 tablets at bedtime as needed for pain take 1 tablet every morning")) {
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, !!m.asNeeded, m.schedule?.recurrence?.anchors]))
      .toEqual([[1, true, undefined], [2, true, ["HS"]], [1, false, ["MORN"]]]);
    expect(members[0].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
  }
});

it("keeps a new measured site's own frequency free of another site's bedtime", () => {
  for (const members of rows("Apply 2 mL to the scalp at bedtime for 2 weeks then apply 1 mL to the arm once daily for 3 days")) {
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.target?.text, m.schedule?.recurrence?.frequency,
      m.schedule?.recurrence?.anchors, m.schedule?.recurrence?.courseLength?.value])).toEqual([
      [2, "scalp", undefined, ["HS"], 2], [1, "arm", 1, undefined, 3]
    ]);
  }
});

it("preserves separate dose spans including the fractional last quantity in a taper", () => {
  const parts = ["Take 3 tablets every morning for 3 days", "take 2 tablets every morning for 3 days",
    "take 1 tablet every morning for 5 days", "take half a tablet daily for 1 week"];
  const parsed = parseSig(parts.join(" then "), { locale: "en" });
  for (const members of rows(parts.join(" then "))) {
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.amounts?.[0]?.quantity?.unit,
      m.schedule?.recurrence?.courseLength?.value])).toEqual([[3, "tab", 3], [2, "tab", 3], [1, "tab", 5], [0.5, "tab", 1]]);
  }
  expect(parsed.meta.canonical.course!.stages.map(stage => stage.administrations[0].syntax?.rawText)).toEqual(parts);
});

it("applies a conditional weekday hold only at the named time of a measured choice", () => {
  const source = "Take 1 tablet in the morning or take 2 tablets at bedtime. Hold the morning dose on Tuesday if dizzy.";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const start = "2027-01-04T00:00:00Z";
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(members.map(m => m.conditionTarget?.excludedWeekdays)).toEqual([["tue"], undefined]);
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    for (const [i, member] of members.entries()) for (const dizzy of [false, true]) {
      const choice = member.choice!;
      const query = {
        orderedAt: start, from: start, timeZone: "UTC", limit: 7, eventClock: { MORN: "08:00", HS: "21:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId },
        evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(c, { dizzy })
      };
      const due = nextDueDoses(dosage, query).filter(d => d.slice(0, 10) < "2027-01-11");
      expect(due).toHaveLength(i || !dizzy ? 7 : 6);
      expect(due.some(d => d.startsWith("2027-01-05T"))).toBe(Boolean(i || !dizzy));
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(i ? 14 : dizzy ? 6 : 7);
    }
  }
});

it("checks a conditional weekday hold on each alternative with the named position", () => {
  const source = "Take 1 tablet every morning or take 2 tablets every morning. Hold the morning dose on Tuesday if dizzy.";
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members.map(m => m.conditionTarget?.excludedWeekdays)).toEqual([["tue"], ["tue"]]);
    for (const [i, m] of members.entries()) {
      const start = "2027-01-04T00:00:00Z";
      const choice = m.choice!;
      const result = calculateTotalUnits({ dosage, from: start, orderedAt: start, timeZone: "UTC",
        eventClock: { MORN: "08:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
        alternativeChoices: { [choice.groupId]: choice.branchId },
        evaluateCondition: c => evaluateMedicationCondition(c, { dizzy: true }) });
      expect(result.totalUnits).toBe(i ? 12 : 6);
    }
  }
});
