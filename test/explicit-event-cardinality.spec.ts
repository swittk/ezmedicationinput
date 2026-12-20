import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, lintSig,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type FhirDosage
} from "../src";

const from = "2027-01-02T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const code = "frequency-clock-count-conflict";
const conflict = expect.objectContaining({ code });

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet once daily before breakfast and dinner", 1, ["ACM", "ACV"]],
  ["กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและเย็น", 1, ["ACM", "ACV"]],
  ["Take 1 tablet twice daily before breakfast, lunch and dinner", 2, ["ACM", "ACD", "ACV"]],
  ["Take 1 tablet once daily before breakfast and at bedtime", 1, ["ACM", "HS"]],
  ["กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและก่อนนอน", 1, ["ACM", "HS"]],
  ["Take 1 tablet once daily before and after breakfast", 1, ["ACM", "PCM"]],
  ["Take 1 tablet once daily with breakfast and after breakfast", 1, ["CM", "PCM"]],
  ["Take 1 tablet once daily in the morning and evening", 1, ["MORN", "EVE"]],
  ["กิน 1 เม็ด วันละครั้ง เช้าและเย็น", 1, ["MORN", "EVE"]],
  ["Take 1 tablet once daily 30 minutes before breakfast and dinner", 1, ["ACM", "ACV"]]
] as const)("preserves the stated daily count and all incompatible events in %s", (source, frequency, when) => {
  const p = parseSig(source);
  expect(p.fhir[0].timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d", when });
  expect(p.warnings.filter(w => w.includes(code))).toHaveLength(1);
  expect(lintSig(source).issues.filter(issue => issue.message.includes(code))).toHaveLength(1);
  for (const input of views(p)) {
    const before = JSON.stringify(input);
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.schedule?.recurrence).toMatchObject({ frequency, anchors: when });
    expect(m.schedule?.code?.coding?.[0].code).toBe(frequency === 1 ? "QD" : "BID");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain(frequency === 1 ? "once daily" : "twice daily");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toMatch(frequency === 1 ? /วันละ(?:\s*1\s*)?ครั้ง/ : /วันละ\s*2\s*ครั้ง/);
    expect(() => nextDueDoses(input, query)).toThrowError(conflict);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(conflict);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("checks the selected standard code independently of text and configured clock collisions", () => {
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const when = [EventTiming.Breakfast, EventTiming["After Breakfast"]];
  const row: FhirDosage = { timing: { code: { coding: [{ system, code: "QD" }] },
    repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const options = { ...query, eventClock: { CM: "08:00", PCM: "08:00" } };
  for (const input of [row, { step: [{ component: [row] }] }, importCanonicalCourse(row)]) {
    const saved = structuredClone(input);
    expect(() => nextDueDoses(input, options)).toThrowError(conflict);
    expect(() => nextDueDosesDetailed(input, options)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...options, dosage: input })).toThrowError(conflict);
    expect(input).toStrictEqual(saved);
  }
});

it("keeps optional positions, qualified events and an uncounted daily period independent", () => {
  for (const tail of ["before breakfast or dinner", "before breakfast or at bedtime", "in the morning or evening"]) {
    const p = parseSig("Take 1 tablet once daily " + tail);
    expect(p.warnings.some(w => w.includes(code))).toBe(false);
    for (const input of views(p))
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
  for (const [source, total] of [
    ["Take 1 tablet once daily in the morning before breakfast", 1],
    ["Take 1 tablet daily before breakfast and dinner", 2],
    ["กิน 1 เม็ด ทุกวัน ก่อนอาหารเช้าและเย็น", 2],
    ["Take 1 tablet twice daily before breakfast and dinner", 2],
    ["Take 1 tablet at most once daily before breakfast and dinner as needed for pain", 1]
  ] as const) {
    const p = parseSig(source);
    expect(p.warnings.some(w => w.includes(code))).toBe(false);
    for (const input of views(p)) {
      expect(nextDueDoses(input, query)).toHaveLength(2);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(total);
    }
  }
});

it.each([
  ["once daily", "30 minutes before breakfast and at bedtime", ["ACM", "HS"]],
  ["once daily", "30 minutes before breakfast 15 minutes before dinner", ["ACM", "ACV"]],
  ["twice daily", "immediately before breakfast; at noon; at bedtime", ["ACM", "NOON", "HS"]]
] as const)("keeps one conflicting %s count with both displacements in %s", (frequency, phrase, anchors) => {
  const source = "Take 1 tablet " + phrase + " " + frequency;
  const p = parseSig(source);
  expect(p.warnings.filter(w => w.indexOf(code) !== -1)).toHaveLength(1);
  for (const v of views(p)) {
    const rows = importCanonicalCourse(v).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: anchors.length - 1, anchors });
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(rows[0].schedule?.code?.text).toBe(phrase);
    expect(() => nextDueDoses(v, query)).toThrowError(conflict);
    expect(() => nextDueDosesDetailed(v, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: v })).toThrowError(conflict);
  }
});

it.each([
  ["once daily", "breakfast", 1, ["ACM", "PCM"], []],
  ["twice daily", "breakfast", 2, ["ACM", "PCM"], ["07:30", "09:00"]],
  ["daily", "breakfast and dinner", 4, ["ACM", "ACV", "PCM", "PCV"], ["07:30", "09:00", "17:30", "19:00"]],
  ["four times daily", "breakfast and dinner", 4, ["ACM", "ACV", "PCM", "PCV"], ["07:30", "09:00", "17:30", "19:00"]],
  ["twice daily", "breakfast and dinner", 2, ["ACM", "PCM", "ACV", "PCV"], []]
] as const)("respects the selected %s count on two measured offsets around %s", (cadence, meals, count, anchors, times) => {
  const phrase = "30 minutes before and 1 hour after " + meals;
  const p = parseSig("Take 2 tablets " + cadence + " " + phrase + " for 2 weeks");
  expect(p.meta.leftoverText).toBeFalsy();
  const checks = { ...query, limit: times.length || 1, eventClock: { CM: "08:00", CV: "18:00" } };
  expect(p.warnings.some(w => w.includes(code))).toBe(!times.length);
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.every(row => row.schedule?.recurrence?.courseLength?.value === 2 &&
      (row.schedule.recurrence.courseLength.code ?? row.schedule.recurrence.courseLength.unit) === FhirPeriodUnit.Week)).toBe(true);
    if (!times.length) {
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: count, anchors });
      expect(rows[0].schedule?.code?.text).toBe(phrase);
      expect(() => nextDueDoses(input, checks)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ ...checks, dosage: input })).toThrowError(conflict);
    } else {
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([2, 2]);
      expect(rows.map(row => row.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(rows.flatMap(row => row.schedule?.recurrence?.anchors ?? [])).toEqual(anchors);
      expect(nextDueDoses(input, checks).map(date => date.slice(11, 16))).toEqual(times);
      expect(calculateTotalUnits({ ...checks, dosage: input }).totalUnits).toBe(2 * count);
    }
  }
});

it("keeps measured Event positions and their course on a prohibition in either dose order", () => {
  const warning = "Do not take 1 tablet twice daily 30 minutes before and 1 hour after breakfast for 2 weeks";
  const positive = "Take 2 tablets at 20:00";
  for (const entry of [warning, warning + "; " + positive, positive + "; " + warning]) {
    const p = parseSig(entry);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext,
      toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
      const input = JSON.parse(JSON.stringify(view));
      const members = importCanonicalCourse(input).stages[0].administrations;
      const action = members[0].syntax?.instructionGraph?.actions?.[0];
      expect(action?.polarity).toBe("negate");
      expect(action?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: 1 }) }),
        expect.objectContaining({ role: "time", text: "30 minutes before and 1 hour after breakfast" }),
        expect.objectContaining({ role: "duration", quantity: expect.objectContaining({ value: 2 }) })
      ]));
      const independent = entry !== warning;
      expect(members.flatMap(row => row.amounts?.map(amount => amount.quantity?.value) ?? []))
        .toEqual(independent ? [2] : []);
      expect(nextDueDoses(input, { ...query, eventClock: { CM: "08:00" } })
        .map(time => time.slice(11, 16))).toEqual(independent ? ["20:00", "20:00"] : []);
    }
  }
});

const distinctEventPositions = "15 minutes before breakfast and 20 minutes before lunch and 1 hour after dinner and 80 minutes after breakfast";

it.each(["", " for 5 days"])("uses the registered position width, not twice or the daily count copied to each row (%j)", bound => {
  const result = parseSig("Take 1 tablet 4 times daily " + distinctEventPositions + bound + ".");
  expect(result.meta.leftoverText).toBeFalsy();
  expect(result.warnings.some(warning => warning.includes(code))).toBe(false);
  const day = { ...query, limit: 4, eventClock: { ACM: "08:00", ACD: "12:00", PCV: "19:00", PCM: "08:00" } };
  for (const wire of [result.fhir, ...views(result)]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
      row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset, row.schedule?.recurrence?.courseLength?.value]))
      .toEqual([[1, 1, ["ACM"], 15, bound ? 5 : undefined], [1, 1, ["ACD"], 20, bound ? 5 : undefined],
        [1, 1, ["PCV"], 60, bound ? 5 : undefined], [1, 1, ["PCM"], 80, bound ? 5 : undefined]]);
    expect(nextDueDoses(wire, day)).toEqual(["2027-01-02T07:45:00+00:00", "2027-01-02T09:20:00+00:00",
      "2027-01-02T11:40:00+00:00", "2027-01-02T20:00:00+00:00"]);
    expect(calculateTotalUnits({ ...day, dosage: wire }).totalUnits).toBe(4);
  }
});

it("does not execute a smaller stated total against a wider measured Event conjunction", () => {
  const result = parseSig("Take 1 tablet once daily " + distinctEventPositions + " for 5 days.");
  expect(result.meta.leftoverText).toBeFalsy();
  expect(result.warnings.filter(warning => warning.includes(code))).toHaveLength(1);
  const day = { ...query, eventClock: { ACM: "08:00", ACD: "12:00", PCV: "19:00", PCM: "08:00" } };
  for (const wire of [result.fhir, ...views(result)]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, courseLength: { value: 5 } });
    expect(new Set(rows[0].schedule?.recurrence?.anchors)).toEqual(new Set(["ACM", "ACD", "PCV", "PCM"]));
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(() => nextDueDoses(wire, day)).toThrowError(conflict);
  }
});

it.each(["", " for 5 days"])("binds a trailing total to the whole native position vector (%j)", bound => {
  const result = parseSig("Take 1 tablet " + distinctEventPositions + " 4 times daily" + bound + ".");
  expect(result.meta.leftoverText).toBeFalsy();
  expect(result.warnings).toEqual([]);
  const day = { ...query, limit: 4, eventClock: { ACM: "08:00", ACD: "12:00", PCV: "19:00", PCM: "08:00" } };
  for (const wire of [result.fhir, ...views(result)]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
      row.schedule?.recurrence?.offset, row.schedule?.recurrence?.courseLength?.value]))
      .toEqual([[1, 1, 15, bound ? 5 : undefined], [1, 1, 20, bound ? 5 : undefined],
        [1, 1, 60, bound ? 5 : undefined], [1, 1, 80, bound ? 5 : undefined]]);
    expect(nextDueDoses(wire, day)).toEqual(["2027-01-02T07:45:00+00:00", "2027-01-02T09:20:00+00:00",
      "2027-01-02T11:40:00+00:00", "2027-01-02T20:00:00+00:00"]);
    expect(calculateTotalUnits({ ...day, dosage: wire }).totalUnits).toBe(4);
  }
});

it("retains a trailing count conflict without scheduling an invented dose", () => {
  const result = parseSig("Take 1 tablet " + distinctEventPositions + " once daily for 5 days.");
  expect(result.meta.leftoverText).toBeFalsy();
  expect(result.warnings.filter(warning => warning.includes(code))).toHaveLength(1);
  const day = { ...query, eventClock: { ACM: "08:00", ACD: "12:00", PCV: "19:00", PCM: "08:00" } };
  for (const wire of [result.fhir, ...views(result)]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, courseLength: { value: 5 } });
    expect(new Set(rows[0].schedule?.recurrence?.anchors)).toEqual(new Set(["ACM", "ACD", "PCV", "PCM"]));
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(() => nextDueDoses(wire, day)).toThrowError(conflict);
  }
});

it.each([" ", ", ", "; "])("retains the same whole written count with typed Time delimiter %j", separator => {
  const phrase = ["immediately before breakfast", "at noon", "at bedtime"].join(separator);
  const parsed = parseSig("Take 1 tablet " + phrase + " twice daily");
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings.filter(warning => warning.includes(code))).toHaveLength(1);
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, anchors: ["ACM", "NOON", "HS"] });
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(rows[0].schedule?.code?.text).toBe(phrase);
    expect(() => nextDueDosesDetailed(wire, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: wire })).toThrowError(conflict);
  }
});

it("leaves a later measured recipient independent across a local position boundary", () => {
  const parsed = parseSig("Take 1 tablet 30 minutes before breakfast 15 minutes before dinner take 2 capsules daily");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.amounts?.[0].quantity.unit,
      row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset]))
      .toEqual([[1, "tab", ["ACM"], 30], [2, "cap", ["ACV"], 15]]);
  }
});

it("keeps a hard sentence boundary from creating a false shared cadence", () => {
  const parsed = parseSig("Take 1 tablet 30 minutes before breakfast. Take 2 capsules 15 minutes before dinner once daily");
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: 30 });
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.anchors).not.toContain("ACV");
  }
});


it("retains the original matching count on three unequal coordinates, without creating a fourth Immediate", () => {
  const parsed = parseSig("Take 1 tablet immediately before breakfast; at noon; at bedtime 3 times daily");
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings.some(warning => warning.includes(code))).toBe(false);
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
      row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset]))
      .toEqual([[1, 1, ["ACM"], 0], [1, 1, ["NOON"], undefined], [1, 1, ["HS"], undefined]]);
    const later = { ...query, eventClock: { ACM: "08:00", NOON: "12:00", HS: "21:00" }, limit: 6 };
    expect(nextDueDosesDetailed(wire, later).map(dose => dose.time))
      .toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T12:00:00+00:00", "2027-01-02T21:00:00+00:00",
        "2027-01-03T08:00:00+00:00", "2027-01-03T12:00:00+00:00", "2027-01-03T21:00:00+00:00"]);
    expect(calculateTotalUnits({ ...later, dosage: wire }).totalUnits).toBe(3);
  }
});

it("retains a registered Time noun and the complete numeric cadence suffix", () => {
  const phrase = "30 minutes before wardbell 15 minutes before dinner";
  const parsed = parseSig("Take 1 tablet " + phrase + " 1 time daily", {
    instructionConceptMap: { wardbell: { code: "wardbell", display: "Ward bell",
      role: AdviceArgumentRole.Time, eventTiming: EventTiming.Breakfast } }
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings.filter(warning => warning.includes(code))).toHaveLength(1);
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["ACM", "ACV"] });
    expect(rows[0].schedule?.code?.text).toBe(phrase);
    expect(() => nextDueDosesDetailed(wire, query)).toThrowError(conflict);
  }
});

const providerTimeLexicon = {
  wardbell: { code: "ward-bell", display: "Ward bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Breakfast },
  restbell: { code: "rest-bell", display: "Rest bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Dinner }
};

it.each(["once daily", "1 time daily"])("keeps the complete %s count after two declared Time nouns", count => {
  const phrase = "30 minutes before wardbell 15 minutes after restbell";
  const parsed = parseSig("Take 1 tablet " + phrase + " " + count, { instructionConceptMap: providerTimeLexicon });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings.filter(warning => warning.includes(code))).toHaveLength(1);
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity.value).toBe(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["ACM", "PCV"] });
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(rows[0].schedule?.code?.text).toBe(phrase);
    expect(() => nextDueDosesDetailed(wire, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: wire })).toThrowError(conflict);
  }
});

it.each([" ", "; "])("publishes each authored provider offset with an independently valid count and %j delimiter", delimiter => {
  const parsed = parseSig("Take 1 tablet 30 minutes before wardbell" + delimiter + "15 minutes after restbell 2 times daily", {
    instructionConceptMap: providerTimeLexicon
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings.some(warning => warning.includes(code))).toBe(false);
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
      row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset]))
      .toEqual([[1, 1, ["ACM"], 30], [1, 1, ["PCV"], 15]]);
    const at = { ...query, eventClock: { ACM: "08:00", PCV: "18:00" }, limit: 4 };
    expect(nextDueDosesDetailed(wire, at).map(dose => dose.time)).toEqual([
      "2027-01-02T07:30:00+00:00", "2027-01-02T18:15:00+00:00",
      "2027-01-03T07:30:00+00:00", "2027-01-03T18:15:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...at, dosage: wire }).totalUnits).toBe(2);
  }
});

const compactMealPositions = "30 นาทีก่อนอาหารเช้า 1 ชั่วโมงหลังอาหารเย็น";

it("reuses the complete registered meal compounds for a contradictory Thai count", () => {
  const parsed = parseSig("รับประทาน 1 เม็ด " + compactMealPositions + " วันละ 1 ครั้ง");
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings.filter(warning => warning.includes(code))).toHaveLength(1);
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["ACM", "PCV"] });
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(rows[0].schedule?.code?.text).toBe(compactMealPositions);
    expect(() => nextDueDosesDetailed(wire, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: wire })).toThrowError(conflict);
  }
});

it("uses each native Thai meal offset once when the written count agrees", () => {
  const parsed = parseSig("รับประทาน 1 เม็ด " + compactMealPositions + " วันละ 2 ครั้ง");
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings.some(warning => warning.includes(code))).toBe(false);
  for (const wire of views(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
      row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset]))
      .toEqual([[1, 1, ["ACM"], 30], [1, 1, ["PCV"], 60]]);
    const at = { ...query, eventClock: { ACM: "08:00", PCV: "20:00" }, limit: 4 };
    expect(nextDueDosesDetailed(wire, at).map(dose => dose.time)).toEqual([
      "2027-01-02T07:30:00+00:00", "2027-01-02T21:00:00+00:00",
      "2027-01-03T07:30:00+00:00", "2027-01-03T21:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...at, dosage: wire }).totalUnits).toBe(2);
  }
});
