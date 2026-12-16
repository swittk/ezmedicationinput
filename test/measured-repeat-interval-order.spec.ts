import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const times = ["00:00", "06:00", "12:00", "18:00"];
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  "Take 1 tablet now, repeat 2 tablets every 6 hours",
  "Take 1 tablet now, repeat 2 tablets every 6 hours for 3 days",
  "1 tablet now, repeat 2 tablets q6h",
  "Take 1 tablet now and repeat 2 tablets every 6 hours",
  "Take 1 tablet now. Repeat 2 tablets every 6 hours",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง",
  "1 เม็ดทันที, กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง",
  "กิน 1 เม็ดทันที และกินซ้ำ 2 เม็ดทุก 6 ชั่วโมง"
])("orders the repeat after the immediate dose in %s", source => {
  for (const dosage of views(source)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(stage => stage.administrations.map(m => m.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 7, quantityKind: "scheduled" });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).split("2 tablets")).toHaveLength(2);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split("2 เม็ด")).toHaveLength(2);
  }
});

it("uses the authored minutes instead of a fixed repeat delay", () => {
  for (const link of [", ", " then ", " "]) for (const input of views("Take 1 tablet now" + link + "repeat 2 tablets every 30 minutes")) {
    const course = importCanonicalCourse(input);
    expect(course.stages.map(stage => stage.administrations.map(m => m.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    expect(nextDueDosesDetailed(input, query).map(d => d.time.slice(11, 16))).toEqual(["00:00", "00:30", "01:00", "01:30"]);
  }
});

it("counts the stated limit on the independently measured repeat", () => {
  for (const dosage of views("Take 1 tablet now, repeat 2 tablets every 6 hours up to 3 doses")) {
    expect(nextDueDosesDetailed(dosage, { ...query, limit: 6 }).map(d => d.time.slice(11, 16))).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 4 })).toMatchObject({ totalUnits: 7, quantityKind: "maximum" });
  }
});

it.each([", ", " and ", ". "])("preserves alternative membership across %s", link => {
  const source = "Take 1 tablet now" + link + "repeat 2 tablets every 6 hours if needed or take 3 tablets at bedtime";
  for (const dosage of views(source)) {
    expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const stages = importCanonicalCourse(dosage).stages, rows = [];
    for (const stage of stages) for (const row of stage.administrations) rows.push(row);
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2, 3]);
    const left = rows[1].choice!, right = rows[2].choice!;
    expect(left.groupId).toBe(right.groupId);
    expect(left.branchId).not.toBe(right.branchId);
    expect(rows[0].choice?.branchId).toBe(link === ". " ? undefined : left.branchId);
    const one = { ...query, alternativeChoices: { [left.groupId]: left.branchId } };
    const two = { ...query, alternativeChoices: { [right.groupId]: right.branchId } };
    const hits = nextDueDosesDetailed(dosage, one);
    expect(hits.map(d => d.time.slice(11, 16))).toEqual(times);
    expect(hits.map(d => d.asNeeded)).toEqual([false, true, true, true]);
    expect(calculateTotalUnits({ ...one, dosage })).toMatchObject({ totalUnits: 7, quantityKind: "maximum" });
    expect(calculateTotalUnits({ ...two, dosage }).totalUnits).toBe(link === ". " ? 4 : 3);
  }
});

it.each(["if pain persists every 6 hours", "every 6 hours if vomiting more than 3 times a day"])(
  "preserves review for a dependent indication in %s", guard => {
    for (const dosage of views("Take 1 tablet now, repeat 2 tablets " + guard + " or take 3 tablets at bedtime")) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 3]);
      const chosen = { ...query, alternativeChoices: { [rows[0].choice!.groupId]: rows[0].choice!.branchId } };
      expect(rows[0].unresolvedFollowUpDose).toBe(true);
      expect(nextDueDosesDetailed(dosage, chosen).map(h => h.time)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(() => calculateTotalUnits({ ...chosen, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each([
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง ถ้าจำเป็น หรือกิน 3 เม็ดก่อนนอน", true],
  ["กิน 1 เม็ดทันที และกินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง เมื่อจำเป็น หรือกิน 3 เม็ดก่อนนอน", true],
  ["Take 1 tablet now. Repeat 2 tablets q6h if needed or take 3 tablets at bedtime", false],
  ["Take 1 tablet now then repeat 2 tablets every 6 hours if needed or take 3 tablets at bedtime", false]
] as const)("uses the selected conjunction to delimit the two dosing branches in %s", (source, joined) => {
  for (const dosage of views(source)) {
    const [first, rest] = importCanonicalCourse(dosage).stages;
    const immediate = first.administrations[0], [repeat, other] = rest.administrations;
    expect(immediate.asNeeded).toBeFalsy();
    expect(repeat.asNeeded).toBe(true);
    expect(other.asNeeded).toBeFalsy();
    const a = repeat.choice!, b = other.choice!;
    expect(immediate.choice?.branchId).toBe(joined ? a.branchId : undefined);
    expect(a.groupId).toBe(b.groupId);
    expect(a.branchId).not.toBe(b.branchId);
    const left = { ...query, alternativeChoices: { [a.groupId]: a.branchId } };
    const right = { ...query, alternativeChoices: { [b.groupId]: b.branchId } };
    expect(nextDueDosesDetailed(dosage, left).map(d => d.time.slice(11, 16))).toEqual(times);
    expect(calculateTotalUnits({ ...left, dosage })).toMatchObject({ totalUnits: 7, quantityKind: "maximum" });
    expect(calculateTotalUnits({ ...right, dosage }).totalUnits).toBe(joined ? 3 : 4);
  }
});

it.each([
  ["Take 1 tablet now, then repeat 2 tablets for 3 doses every 6 hours", false],
  ["Take 1 tablet now, repeat 2 tablets up to 3 doses every 6 hours", true],
  ["กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ด จำนวน 3 ครั้ง ทุก 6 ชั่วโมง", false]
] as const)("keeps a preceding occurrence bound on the later measured cadence in %s", (source, maximum) => {
  for (const dosage of views(source)) {
    const course = importCanonicalCourse(dosage);
    expect(course.stages.map(stage => stage.administrations.map(row => row.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    const first = course.stages[0].administrations[0], next = course.stages[1].administrations[0];
    expect(first.schedule?.recurrence?.period).toBeUndefined();
    expect(next.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", [maximum ? "countMax" : "count"]: 3 });
    expect(nextDueDosesDetailed(dosage, { ...query, durationValue: 3, limit: 12 }).map(d => d.time.slice(11, 16))).toEqual(times);
  }
});

it("starts a preceding course bound after the initial dose, without a simultaneous second dose", () => {
  for (const dosage of views("Take 1 tablet now, repeat 2 tablets for 2 days every 6 hours")) {
    const course = importCanonicalCourse(dosage);
    expect(course.stages.map(stage => stage.administrations.map(row => row.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    const due = nextDueDosesDetailed(dosage, { ...query, durationValue: 4, limit: 12 });
    expect(due.map(d => d.time.slice(11, 16))).toEqual([...times, "00:00", "06:00", "12:00", "18:00", "00:00"]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 4, limit: 12 }).totalUnits).toBe(17);
  }
});
