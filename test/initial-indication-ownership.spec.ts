import { expect, it } from "vitest";
import { type CanonicalAdministration, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00" }, limit: 4,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

function administrations(v: Parameters<typeof importCanonicalCourse>[0]) {
  const rows: CanonicalAdministration[] = [];
  for (const stage of importCanonicalCourse(v).stages) {
    for (const row of stage.administrations) rows.push(row);
  }
  return rows;
}

function checkWash(source: string) {
  for (const v of views(source)) {
    const rows = administrations(v);
    expect(rows).toHaveLength(2);
    let wash;
    for (const row of rows) {
      wash = row.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "wash");
      if (wash) break;
    }
    expect(wash?.sourceText).toBe("Wash your hands as needed");
    expect(rows.some(row => row.asNeeded)).toBe(false);
    expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 2, unit: "cap" }, { value: 2, unit: "cap" }
    ]);
    expect(rows.map(row => row.excludedWeekdays)).toEqual([["tue"], undefined]);
    const points = nextDueDosesDetailed(v, query);
    expect(points.some(point => point.asNeeded)).toBe(false);
    expect(points.slice(0, 3).map(point => point.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 6, unit: "cap", quantityKind: "scheduled"
    });
  }
}

it("keeps the indication on handwashing before a capsule calendar with a Tuesday hold", () => {
  checkWash("Wash your hands as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.");
});

it("keeps a capsule calendar fixed across a comma after handwashing as needed", () => {
  checkWash("Wash your hands as needed, Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.");
});

it("retains the targeted morning hold even without final punctuation", () => {
  checkWash("Wash your hands as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday");
});

it("retains the complete initial pain indication and its eight-hour recipient", () => {
  for (const v of views("As needed for pain, take 2 capsules every 8 hours.")) {
    const rows = administrations(v);
    expect(rows).toHaveLength(1);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].syntax?.prn?.reason).toMatchObject({ text: "pain", coding: { code: "22253000" } });
    expect(rows[0].schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
    const points = nextDueDosesDetailed(v, query);
    expect(points).toHaveLength(4);
    expect(points.every(point => point.asNeeded)).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 42, unit: "cap", quantityKind: "maximum"
    });
  }
});

it("keeps the initial indication on its phase before a later scheduled administration", () => {
  for (const v of views("As needed for pain, take 1 tablet daily, then take 2 tablets daily.")) {
    const rows = administrations(v);
    expect(rows.map(row => Boolean(row.asNeeded))).toEqual([true, false]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
  }
});

it.each([
  ["Take 1 tablet now; if dizzy up to 2 doses", false, false, false],
  ["Take 1 tablet at 8 am. If dizzy up to 2 doses every 6 hours", true, true, false],
  ["Take 1 tablet at 8 am. If dizzy every 6 hours up to 2 doses", true, true, false],
  ["Take 1 tablet now; if dizzy up to 2 doses per day", false, false, true],
  ["Take 1 tablet now; if dizzy up to twice daily", false, false, true],
  ["กิน 1 เม็ด ทันที; ถ้าเวียนศีรษะ ไม่เกิน 2 ครั้ง", false, false, false],
  ["กิน 1 เม็ด ทันที; ถ้าเวียนศีรษะ ทุก 6 ชั่วโมง ไม่เกิน 2 ครั้ง", false, true, false],
  ["กิน 1 เม็ด ทันที; ถ้าเวียนศีรษะ ไม่เกิน 2 ครั้ง ทุก 6 ชั่วโมง", false, true, false],
  ["กิน 1 เม็ด ทันที; ถ้าเวียนศีรษะ ไม่เกินวันละ 2 ครั้ง", false, false, true]
] as const)("keeps an independent indicated limit separate from the preceding dose in %s", (source, clock, timed, daily) => {
  for (const v of views(source)) {
    const c = importCanonicalCourse(v);
    expect(c.instruction).toBe(source);
    expect(c.stages.map(s => s.administrations.length)).toEqual([2]);
    const [first, second] = c.stages[0].administrations;
    expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(first.asNeeded).toBeFalsy();
    // Import also records which FHIR Timing fields supplied this recurrence.
    const { provenance, ...timing } = first.schedule!.recurrence!;
    expect(timing).toEqual(clock ? { clocks: ["08:00:00"] } : { anchors: ["IMD"] });
    if (provenance) expect(provenance).toEqual(clock ? { timeOfDay: ["08:00:00"] } : { when: ["IMD"] });
    expect(second.amounts?.[0]).toBeUndefined();
    expect(second.asNeeded).toBe(true);
    expect(second.syntax?.prn?.reason?.coding?.code).toBe("404640003");
    const recurrence = second.schedule?.recurrence;
    if (daily) {
      expect(recurrence?.occurrenceCap).toMatchObject({ max: 2, period: 1, periodUnit: "d" });
      expect(recurrence?.countMax).toBeUndefined();
    } else expect(recurrence?.countMax).toBe(2);
    if (timed) expect(recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    const due = nextDueDosesDetailed(v, query);
    expect(due.filter(d => !d.asNeeded)[0].time).toBe(clock ? "2027-01-04T08:00:00+00:00" : "2027-01-04T00:00:00+00:00");
    expect(due.filter(d => d.asNeeded).map(d => d.time)).toEqual(timed
      ? ["2027-01-04T00:00:00+00:00", "2027-01-04T06:00:00+00:00"] : []);
    expect(() => calculateTotalUnits({ ...query, dosage: v })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("keeps a further unlinked condition for review after an independent indicated limit", () => {
  const source = "Take one tablet now; if dizzy up to 2 doses if fever";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBe("if fever");
  for (const v of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
    const c = importCanonicalCourse(v);
    expect(c.instruction).toBe(source);
    const [first, second] = c.stages[0].administrations;
    expect(first.asNeeded).toBeFalsy();
    expect(second.syntax?.prn?.reasons?.map(r => r.text)).toEqual(["dizziness"]);
    expect(second.schedule?.recurrence?.countMax).toBe(2);
    expect(() => calculateTotalUnits({ ...query, dosage: v })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("keeps a postposed indication and limit on the preceding dose within one command", () => {
  for (const v of views("Take 1 tablet every 6 hours if dizzy up to 2 doses")) {
    const c = importCanonicalCourse(v);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1]);
    const row = c.stages[0].administrations[0];
    expect(row.asNeeded).toBe(true);
    expect(row.schedule?.recurrence).toMatchObject({ countMax: 2, period: 6, periodUnit: "h" });
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(2);
  }
});

it.each([
  "Take 1 tablet now; if dizzy every 6 hours up to 2 doses",
  "Take 1 tablet now; if dizzy up to 2 doses every 6 hours"
])("keeps the sole known immediate dose before either wording of the independent ceiling: %s", source => {
  for (const v of views(source)) {
    const [initial, optional] = administrations(v);
    expect(initial.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(initial.asNeeded).toBeFalsy();
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(optional.amounts?.length ?? 0).toBe(0);
    expect(optional.syntax?.prn?.reason?.coding?.code).toBe("404640003");
    expect(optional.schedule?.recurrence).toMatchObject({ countMax: 2, period: 6, periodUnit: "h" });
    const due = nextDueDosesDetailed(v, query);
    expect(due.filter(d => !d.asNeeded).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["2027-01-04T00:00:00+00:00", 1]]);
    expect(due.filter(d => d.asNeeded).map(d => d.administration.amounts?.length ?? 0)).toEqual([0, 0]);
    expect(() => calculateTotalUnits({ ...query, dosage: v }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});
