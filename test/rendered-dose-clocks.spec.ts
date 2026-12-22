import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const timing = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  eventClock: { HS: "22:00" }
};

it.each([
  { source: "Take 1 tablet at 08:00 and 20:00 daily; drink the medicine at bedtime", count: 2 },
])("keeps the rendered clock count off the other event in $source", ({ source, count }) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    const recurrence = course.stages[0].administrations[0].schedule?.recurrence;
    expect(recurrence?.frequency).toBe(count);
    expect(recurrence?.clocks).toHaveLength(count);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/daily at bedtime|at bedtime daily/i);
    expect(en).not.toMatch(/twice daily|three times daily/i);
    expect(th).toMatch(/ทุกวัน ก่อนนอน|ก่อนนอน ทุกวัน/u);
    for (const label of [en, th]) {
      expect(label.match(/08:00/g)).toHaveLength(1);
      expect(label.match(/20:00/g)).toHaveLength(1);
    }
    const hours = count === 2 ? ["08", "20", "22"] : ["08", "12", "20", "22"];
    expect(nextDueDoses(input, { ...timing, limit: hours.length }))
      .toEqual(hours.map(hour => "2027-01-01T" + hour + ":00:00+00:00"));
    expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2 * hours.length, unit: "tab" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

function detachedForms(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = structuredClone(parsed.fhirNext);
  return [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))];
}

it.each([
  { source: "Take 1 tablet at 08:00, 12:00 and 20:00 daily; swallow it at bedtime", clocks: ["08", "12", "20"], terminal: "swallow" },
  { source: "กิน 1 เม็ด เวลา 08:00 และ 20:00 ทุกวัน; กลืนยานี้ก่อนนอน", clocks: ["08", "20"], terminal: "swallow" }
])("keeps the rendered clock count off the other event in $source", ({ source, clocks, terminal }) => {
  const sameDay = (day: string) => clocks.map(hour => ["2027-01-" + day + "T" + hour + ":00:00+00:00", 1]);
  const afterBoundary = source.indexOf(";") + 1;
  for (const input of detachedForms(source)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
      member.syntax?.instructionGraph?.actions ?? []));
    const advice = actions.find(action => action.span.start > afterBoundary && action.predicate.lemma === terminal);
    expect(advice?.sourceText).toBe(source.slice(afterBoundary).trim());
    expect(advice?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Time, normalized: "HS"
    }));
    expect(advice?.args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
    const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(english).toMatch(/bedtime|before sleep/iu);
    // An English advice segment may retain the exact authored wording in Thai.
    if (source.startsWith("Take")) expect(thai).toMatch(/ก่อนนอน|เวลาเข้านอน|Swallow it at bedtime/iu);
    else expect(thai).toMatch(/ก่อนนอน|เวลาเข้านอน/u);
    for (const display of [english, thai]) {
      expect(display.match(/\b(?:08:00|8:00\s*am)(?!\d)/giu) ?? []).toHaveLength(1);
      expect(display.match(/\b(?:20:00|8:00\s*pm)(?!\d)/giu) ?? []).toHaveLength(1);
    }
    const due = nextDueDosesDetailed(input, { ...timing, limit: 16 })
      .filter(item => item.time < "2027-01-03" && item.administration.amounts?.length);
    expect(due.map(item => [item.time, item.administration.amounts?.[0].quantity.value]))
      .toEqual([...sameDay("01"), ...sameDay("02")]);
    expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2 * clocks.length, unit: "tab" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  "Take 1 tablet at 08:00 and 20:00 daily; take 2 tablets at bedtime",
  "กิน 1 เม็ด เวลา 08:00 และ 20:00 ทุกวัน; กิน 2 เม็ด ก่อนนอน"
])("retains an independently authored bedtime Amount: %s", source => {
  const schedule = [
    ["2027-01-01T08:00:00+00:00", 1], ["2027-01-01T20:00:00+00:00", 1], ["2027-01-01T22:00:00+00:00", 2],
    ["2027-01-02T08:00:00+00:00", 1], ["2027-01-02T20:00:00+00:00", 1], ["2027-01-02T22:00:00+00:00", 2]
  ];
  for (const input of detachedForms(source)) {
    expect(nextDueDosesDetailed(input, { ...timing, limit: 6 }).map(item =>
      [item.time, item.administration.amounts?.[0].quantity.value])).toEqual(schedule);
    expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 8, unit: "tab" });
  }
});

it.each([
  { source: "Take 1 tablet daily; swallow it at bedtime", value: 1, unit: "tab" },
  { source: "กิน 1 เม็ด วันละครั้ง; กลืนยานี้ก่อนนอน", value: 1, unit: "tab" },
  { source: "Pour 5 mL into a cup; drink at bedtime", value: 5, unit: "mL" }
])("uses actual bedtime timing for a still unpositioned measure: $source", ({ source, value, unit }) => {
  for (const input of detachedForms(source)) {
    expect(nextDueDosesDetailed(input, { ...timing, limit: 2 }).map(item =>
      [item.time, item.administration.amounts?.[0].quantity.value, item.administration.amounts?.[0].quantity.unit]))
      .toEqual([["2027-01-01T22:00:00+00:00", value, unit], ["2027-01-02T22:00:00+00:00", value, unit]]);
    expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: value * 2, unit });
  }
});

it("renders the daily dose clock once and retains its authored morning qualifier in the graph", () => {
  const result = parseSig("Take 1 tablet now, then have 2 tablets every morning at 08:00 for 3 days");
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(view));
    const event = importCanonicalCourse(input).stages[1].administrations[0];
    const graph = event.syntax?.instructionGraph;
    const owner = graph?.primaryOwnership?.dose;
    expect(owner?.clockDaypartArgumentIndex).toBeDefined();
    expect(graph?.actions[owner!.actionIndex].args[owner!.clockDaypartArgumentIndex!].normalized).toBe("MORN");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("2 tablets daily at 8:00 am for 3 days");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("2 เม็ด ทุกวัน เวลา 08:00");
  }
});


it("keeps an already selected breakfast position separate from a bedtime medication reference", () => {
  const source = "Take 1 tablet before breakfast; swallow it at bedtime";
  const query = { ...timing, eventClock: { ...timing.eventClock, ACM: "07:30" } };
  for (const input of detachedForms(source)) {
    expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(item =>
      [item.time, item.administration.amounts?.[0].quantity.value])).toEqual([
        ["2027-01-01T07:30:00+00:00", 1], ["2027-01-02T07:30:00+00:00", 1]
      ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});

it.each([
  { phrase: "morning at 08:00 for 3 days", time: "08:00", days: 3 },
  { phrase: "evening at 20:05 for 2 days", time: "20:05", days: 2 }
])("retains the complete dose and its own finite clock after Immediate: $phrase", ({ phrase, time, days }) => {
  const parsed = parseSig("Take 1 tablet now, then have 2 tablets every " + phrase + ".");
  const r6 = structuredClone(parsed.fhirNext);
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, limit: 8, timeZone: "UTC", durationValue: 5, durationUnit: FhirPeriodUnit.Day };
  for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir),
    r6, structuredClone(toFhirR5Dosages(r6))]) {
    const expected: [string,number][] = [[from.replace("Z","+00:00"), 1]];
    for (let day = 4; day < 4 + days; day++) expected.push(["2027-01-0"+day+"T"+time+":00+00:00",2]);
    expect(nextDueDosesDetailed(input, query).map(dose =>
      [dose.time, dose.administration.amounts?.[0].quantity.value])).toEqual(expected);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 1 + 2 * days, unit: "tab" });
  }
});
