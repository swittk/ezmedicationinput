import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.canonical.course?.instruction).toBe(source);
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

describe("local PRN after a complete routine dose", () => {
  it.each([
    "1 tab po bid, 2 tabs po prn insomnia hs",
    "1 tab po bid, 2 tabs po hs prn insomnia",
    "Take 1 tablet twice daily and 2 tablets at bedtime as needed for pain",
    "กิน 1 เม็ด วันละ 2 ครั้ง และ 2 เม็ด เมื่อปวด ก่อนนอน"
  ])("retains one routine cadence and one bedtime opportunity in %s", source => {
    for (const input of views(source)) {
      const [first, second] = importCanonicalCourse(input).stages[0].administrations;
      expect(first.asNeeded).not.toBe(true);
      expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(first.schedule?.recurrence?.anchors).toBeUndefined();
      expect(second.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(second.asNeeded).toBe(true);
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00", "2026-12-01T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "maximum" });
    }
  });

  it.each(["Take 1 tablet once daily and take 1 tablet at bedtime if needed.",
    "กิน 1 เม็ด ทุกวัน และ 2 เม็ด ก่อนนอน เมื่อจำเป็น"])("selects the conditional reading on the adjacent dose in %s", source => {
    for (const input of views(source)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => !!m.asNeeded)).toEqual([false, true]);
      expect(members[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    }
  });

  it("keeps the clinic's indication local", () => {
    const coding = { system: "urn:clinic", code: "ZB", display: "Zorbix" };
    for (const input of views("1 tab po bid, 2 tabs po prn Zorbix hs",
      { prnReasonMap: { zorbix: { text: "Zorbix", coding } } })) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[0].syntax?.prn?.reason).toBeUndefined();
      expect(members[1].syntax?.prn?.reason?.coding).toMatchObject(coding);
    }
  });


  const mixed = "1 tab po bid, 2 tabs po prn insomnia hs";
  const note = "as routine + 1 dose if not sleepy";
  it.each(["", ".", " for 7 days"])("preserves a qualified restatement and the outer course %s", suffix => {
    for (const input of views(mixed + " (2 tabs " + note + " hs)" + suffix)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(m => !!m.asNeeded)).toEqual([false, true]);
      expect(members[1].additionalInstructions).toContainEqual(expect.objectContaining({ text: note }));
      if (suffix.includes("7")) for (const m of members)
        expect(m.schedule?.recurrence?.courseLength?.value).toBe(7);
      for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(note);
      }
    }
  });

  it.each([
    ["(take 2 tabs " + note + " hs)", 2, "HS"],
    ["(1 tab " + note + " hs)", 1, "HS"],
    ["(2 tabs " + note + " in the morning)", 2, "MORN"],
    ["(2 tabs " + note + " hs", 2, "HS"],
    ["2 tabs " + note + " hs", 2, "HS"]
  ] as const)("keeps the independent administration in %s", (suffix, quantity, anchor) => {
    for (const input of views(mixed + " " + suffix)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2, quantity]);
      expect(members.map(m => !!m.asNeeded)).toEqual([false, true, false]);
      expect(members[2].schedule?.recurrence?.anchors).toEqual([anchor]);
    }
  });

  it("keeps an independently measured dose with a different time after a parenthesis", () => {
    for (const input of views("Take 1 tablet daily (with food).2 tablets at bedtime")) {
      const members = importCanonicalCourse(input).stages.flatMap(g => g.administrations);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    }
  });
});

describe("a separate measured directive after an immediate dose", () => {
  const now = "2026-12-01T00:00:00+00:00", later = "2026-12-01T06:00:00+00:00";

  it.each([
    "Take 1 tablet now PRN take 2 tablets after 6 hours",
    "Take 1 tablet now if needed take 2 tablets in 6 hours",
    "Take 1 tablet now if needed take 2 tablets in 6 hours.",
    "Take 1 tablet now as needed take 2 tablets after 6 hours",
    "Take 1 tablet now if pain persists take 2 tablets after 6 hours",
    "Take 1 tablet now, take 2 tablets after 6 hours PRN",
    "Take 1 tablet now and take 2 tablets after 6 hours if needed",
    "Take 1 tablet now take 2 tablets after 6 hours PRN",
    "Take 1 tablet now take 2 tablets after 6 hours PRN.",
    "กิน 1 เม็ดทันที ถ้าจำเป็นให้กิน 2 เม็ดหลัง 6 ชั่วโมง",
    "กิน 1 เม็ดทันที ถ้ายังปวดให้กิน 2 เม็ดหลัง 6 ชั่วโมง"
  ])("keeps the guard and delay on the second dose in %s", source => {
    for (const input of views(source)) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(m => [m.amounts?.[0]?.quantity?.value, !!m.asNeeded, m.delayMinutes]))
        .toEqual([[1, false, undefined], [2, true, 360]]);
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(nextDueDoses(input, query)).toEqual([now]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).match(/360/gu)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each(["PRN Zorbix take 2 tablets after 6 hours", "take 2 tablets after 6 hours PRN Zorbix"])
  ("keeps the registered indication on its measured recipient in %s", tail => {
    const coding = { system: "urn:clinic", code: "ZB", display: "Zorbix" };
    for (const input of views("Take 1 tablet now " + tail, { prnReasonMap: { zorbix: { text: "Zorbix", coding } } })) {
      const [first, second] = importCanonicalCourse(input).stages[0].administrations;
      expect(first.asNeeded).not.toBe(true);
      expect(first.syntax?.prn?.reason).toBeUndefined();
      expect(second.syntax?.prn?.reason?.coding).toMatchObject(coding);
      expect(nextDueDoses(input, query)).toEqual([now]);
    }
  });

  it.each(["Take 1 tablet now if SBP > 160 take 2 tablets after 6 hours",
    "Take 1 tablet now take 2 tablets after 6 hours if SBP > 160",
    "Take 1 tablet now, take 2 tablets after 6 hours if SBP > 160"
  ])("evaluates only the independently measured follow-up in %s", source => {
    for (const input of views(source)) {
      const [first, second] = importCanonicalCourse(input).stages[0].administrations;
      expect(first.predicate).toBeUndefined();
      expect(second.predicate).toMatchObject({
        kind: "measurement", name: "sbp", operation: "gt", value: 160
      });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual([now]);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([now, later]);
    }
  });

  it("keeps the stated cadence as PRN opportunities on the second amount", () => {
    for (const input of views("Take 1 tablet now take 2 tablets every 6 hours PRN")) {
      const due = nextDueDosesDetailed(input, query);
      expect(due.map(item => [item.time, item.asNeeded])).toEqual([[now, false], [now, true], [later, true]]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 9, quantityKind: "maximum" });
    }
  });

  it("keeps both explicit points when no guard was authored", () => {
    for (const input of views("Take 1 tablet now take 2 tablets after 6 hours")) {
      expect(nextDueDoses(input, query)).toEqual([now, later]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, quantityKind: "scheduled" });
    }
  });
});

describe("a new measured command after an indication", () => {
  function administrations(input: ReturnType<typeof views>[number]) {
    const { stages } = importCanonicalCourse(input);
    const members: typeof stages[number]["administrations"] = [];
    for (const stage of stages) {
      for (const member of stage.administrations) members.push(member);
    }
    return members;
  }

  const en = "Take 1 tablet at 06:00 and take 2 tablets at 07:00";
  const th = "รับประทาน 1 เม็ด เวลา 06:00 และรับประทาน 2 เม็ด เวลา 07:00";
  it.each([
    en + " if dizzy take 3 tablets at 09:00.",
    en + " if dizzy, take 3 tablets at 09:00.",
    en + " if dizzy then take 3 tablets at 09:00.",
    th + " ถ้าเวียนหัว รับประทาน 3 เม็ด เวลา 09:00",
    th + " ถ้าเวียนหัว, รับประทาน 3 เม็ด เวลา 09:00",
    th + " ถ้าเวียนหัว ให้รับประทาน 3 เม็ด เวลา 09:00"
  ])("keeps the condition on its own consequent in %s", source => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations.map(m =>
        [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.clocks, !!m.asNeeded]))
        .toEqual([[1, ["06:00:00"], false], [2, ["07:00:00"], false], [3, ["09:00:00"], true]]);
    }
  });
  it.each([
    "Take 1 tablet at 06:00 if dizzy take 3 tablets at 09:00.",
    "รับประทาน 1 เม็ด เวลา 06:00 ถ้าเวียนหัว รับประทาน 3 เม็ด เวลา 09:00"
  ])("keeps both possible owners available until the following command closes in %s", source => {
    for (const input of views(source)) {
      const members = administrations(input);
      expect(members.map(m => [m.amounts?.[0]?.quantity?.value, !!m.asNeeded]))
        .toEqual([[1, false], [3, true]]);
    }
  });
  it.each([
    en + " if dizzy. Take 3 tablets at 09:00.",
    th + " ถ้าเวียนหัว; รับประทาน 3 เม็ด เวลา 09:00"
  ])("retains a postposed condition before an independent boundary in %s", source => {
    for (const input of views(source)) {
      const members = administrations(input);
      expect(members.map(m => [m.amounts?.[0]?.quantity?.value, !!m.asNeeded]))
        .toEqual([[1, true], [2, true], [3, false]]);
    }
  });
});
