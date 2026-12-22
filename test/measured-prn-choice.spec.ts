import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

function freshViews(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]
    .map(input => JSON.parse(JSON.stringify(input)));
}

describe("measured alternatives after an indication", () => {
  it.each([
    ["Take 1 tablet as needed for pain or 2 tablets as needed for fever", "pain", "fever", 1, 2],
    ["Take 2 tablets PRN fever or take 1 tablet PRN pain", "fever", "pain", 2, 1],
    ["Take 1 tablet PRN pain or half a tablet PRN fever", "pain", "fever", 1, 0.5],
    ["กินครั้งละ 1 เม็ด เมื่อปวด หรือ 2 เม็ด เมื่อมีไข้", "ปวด", "มีไข้", 1, 2],
    ["รับประทาน 1 เม็ด เมื่อปวด หรือ รับประทาน 2 เม็ด เมื่อมีไข้", "ปวด", "มีไข้", 1, 2]
  ] as const)("keeps each dose and its own indication: %s", (source, first, second, a, b) => {
    const query = { timeZone: "UTC", orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", limit: 2 };
    for (const input of freshViews(source)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members.map(x => x.amounts?.[0].quantity?.value)).toEqual([a, b]);
      expect(members.map(x => x.asNeeded)).toEqual([true, true]);
      expect(members.map(x => x.syntax?.prn?.reason?.text)).toEqual([first, second]);
      expect(members[0].choice?.groupId).toBeTruthy();
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      expect(() => nextDueDoses(input, query)).toThrow(/alternativeChoices/u);
      for (const member of members) {
        const choice = member.choice!;
        expect(nextDueDoses(input, { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } })).toEqual([]);
      }
    }
  });

  it("retains a measured range without treating it as a symptom", () => {
    for (const input of freshViews("Take 1 tablet PRN pain or 2-3 tablets PRN fever")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[1].amounts?.[0].range).toMatchObject({ low: { value: 2 }, high: { value: 3 } });
      expect(members.map(x => x.syntax?.prn?.reason?.text)).toEqual(["pain", "fever"]);
    }
  });

  it.each([
    ["Take 1 tablet PRN pain or 2 tablets at night", 0],
    ["Take 1 tablet at night or 2 tablets PRN fever", 1]
  ] as const)("keeps independently qualified branches local: %s", (source, index) => {
    for (const input of freshViews(source)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[index].asNeeded).toBe(true);
      expect(members[index].schedule?.recurrence?.anchors).toBeUndefined();
      expect(members[1 - index].asNeeded).not.toBe(true);
      expect(members[1 - index].schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
    }
  });

  it("keeps a list of symptoms inside the same indication", () => {
    for (const input of freshViews("Take 1 tablet PRN pain or fever")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].choice).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("pain or fever");
    }
  });
  it("separates conditional need from both authored indications", () => {
    const source = "Take 1 tablet if needed for pain or 2 tablets if needed for fever";
    for (const input of freshViews(source)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(x => x.syntax?.prn?.reason?.text)).toEqual(["pain", "fever"]);
      expect(members.map(x => x.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(x => x.asNeeded)).toEqual([true, true]);
      expect(members[0].choice?.groupId).toBeTruthy();
      expect(members[1].choice?.groupId).toBe(members[0].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    }
  });

  it("keeps a bounded need without inventing a reason", () => {
    for (const input of freshViews("Take 1 tablet if needed for 3 days")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason).toBeUndefined();
      const duration = member.schedule?.recurrence?.courseLength;
      expect(duration?.value).toBe(3);
      expect(duration?.code ?? duration?.unit).toBe("d");
    }
  });
});

describe("a separate immediate dose before measured alternatives", () => {
  const start = "2027-01-01T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
  const ordinary = "Take 1 tablet now, take 2 tablets twice daily on 2 and 3 January 2027 PRN or repeat 1 tablet daily PRN";
  const options: ParseOptions = { instructionActionMap: { retake: { code: "retry", display: "Retake",
    semanticClass: "repeat", procedural: true, realizer: "relation-duration", acceptsAmount: true, definesDose: true } } };
  it.each([
    [ordinary, undefined],
    [ordinary.replace("take 2", "retake 2"), options],
    ["กิน 1 เม็ดทันที, กิน 2 เม็ด วันละ 2 ครั้ง วันที่ 2 และ 3 มกราคม 2027 เมื่อจำเป็น หรือกินซ้ำ 1 เม็ด วันละครั้ง เมื่อจำเป็น", undefined]
  ] as const)("requires the immediate dose in either branch of %s", (source, config) => {
    const p = parseSig(source, config);
    for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir),
      structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages.map(s => s.administrations.length)).toEqual([3]);
      const [first, left, right] = course.stages[0].administrations;
      expect(first.choice).toBeUndefined();
      expect(first.asNeeded).toBeFalsy();
      expect([left.asNeeded, right.asNeeded]).toEqual([true, true]);
      expect(left.choice?.groupId).toBeTruthy();
      expect(left.choice?.groupId).toBe(right.choice?.groupId);
      expect(left.choice?.branchId).not.toBe(right.choice?.branchId);
      expect(right.syntax?.instructionGraph?.actions).toBeUndefined();
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      for (const member of [left, right]) {
        const { groupId, branchId } = member.choice!;
        const selected = { ...query, alternativeChoices: { [groupId]: branchId } };
        const times = nextDueDosesDetailed(dosage, selected);
        expect(times.map(d => d.asNeeded)).toEqual([false, true]);
        expect(times[0].time.slice(0, 16)).toBe("2027-01-01T00:00");
        expect(calculateTotalUnits({ dosage, ...selected }).totalUnits).toBe(member === left ? 9 : 5);
      }
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).not.toMatch(/immediately as needed|then repeat 1 tablet/i);
    }
  });

  it("requires the original choice even when the second timed branch uses an ordinary named Method", () => {
    const source = ordinary.replace("repeat 1 tablet", "take 1 tablet");
    for (const dosage of freshViews(source)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 1]);
      expect(rows[0].choice).toBeUndefined();
      expect([rows[1].asNeeded, rows[2].asNeeded]).toEqual([true, true]);
      const first = rows[1].choice!, last = rows[2].choice!;
      expect(first.groupId).toBe(last.groupId);
      expect(first.branchId).not.toBe(last.branchId);
      expect(() => calculateTotalUnits({ dosage, ...query }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      for (const [choice, total] of [[first, 9], [last, 5]] as const) {
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(dosage, selected).map(row => row.asNeeded)).toEqual([false, true]);
        expect(calculateTotalUnits({ dosage, ...selected }).totalUnits).toBe(total);
      }
    }
  });

  it("keeps an explicit initial alternative and a separately authored initial PRN", () => {
    for (const dosage of freshViews(ordinary.replace("now, ", "now or "))) {
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      expect(members).toHaveLength(3);
      expect(members[0].choice?.groupId).toBeTruthy();
      expect(members.every(m => m.choice?.groupId === members[0].choice?.groupId)).toBe(true);
      expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(3);
    }
    for (const dosage of freshViews(ordinary.replace("now,", "now PRN,"))) {
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].asNeeded).toBe(true);
    }
  });
});
