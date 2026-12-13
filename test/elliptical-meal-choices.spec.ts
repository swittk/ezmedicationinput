import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  "กิน 1 เม็ด หลังอาหารเช้าหรือกลางวันหรือเย็น 7 วัน",
  "กิน 1 เม็ด หลังอาหารเช้าหรืออาหารกลางวันหรืออาหารเย็น 7 วัน"
])("keeps one choice and the entire course for %s", source => {
  const p = parseSig(source, { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhirNext.renderedInstruction).toBe(source);
  for (const view of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["PCM"], ["PCD"], ["PCV"]]);
    expect(members.every(m => m.choice && m.choice.groupId === members[0].choice?.groupId)).toBe(true);
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(3);
    for (const m of members) {
      const length = m.schedule?.recurrence?.courseLength;
      expect(length?.value).toBe(7);
      expect(length?.code ?? length?.unit).toBe("d");
    }
  }
});

it("keeps a conjunction under one after-meal schedule", () => {
  const p = parseSig("กิน 1 เม็ด หลังอาหารเช้าและเย็น", { locale: "th" });
  expect(p.fhir).toHaveLength(1);
  expect(p.fhir[0].timing?.repeat?.when).toEqual(["PCM", "PCV"]);
  expect(p.meta.canonical.course!.stages[0].administrations[0].choice).toBeUndefined();
});

it.each([
  ["Take 1 tablet before breakfast or dinner 30 minutes", ["ACM", "ACV"], 30, undefined],
  ["Take 1 tablet daily after breakfast or lunch or dinner 30 minutes", ["PCM", "PCD", "PCV"], 30, undefined],
  ["กิน 1 เม็ด หลังอาหารเช้าหรือเย็น 1 ชั่วโมง", ["PCM", "PCV"], 60, undefined],
  ["กิน 1 เม็ด ก่อนอาหารเช้าหรือเย็น 30 นาที เป็นเวลา 3 วัน", ["ACM", "ACV"], 30, 3],
  ["Take 1 tablet before breakfast or dinner 1 hour for 7 days", ["ACM", "ACV"], 60, 7]
] as const)("shares a postposed measure over one governed choice in %s", (source, anchors, offset, days) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual(anchors.map(a => [a]));
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(anchors.length);
    for (const m of members) {
      expect(m.choice?.groupId).toBeTruthy();
      expect(m.choice?.groupId).toBe(members[0].choice?.groupId);
      expect(m.amounts?.[0].quantity?.value).toBe(1);
      const timing = m.schedule?.recurrence;
      expect(timing?.offset).toBe(offset);
      if (days === undefined) expect(timing?.courseLength).toBeUndefined();
      else {
        expect(timing?.courseLength?.value).toBe(days);
        expect(timing?.courseLength?.code ?? timing?.courseLength?.unit).toBe("d");
      }
    }
  }
});

it("keeps an explicit short course separate from an inclusive offset bound", () => {
  const stem = "Take 1 tablet before breakfast or dinner ";
  const duration = parseSig(stem + "for 30 minutes");
  const bounded = parseSig(stem + "at least 30 minutes");
  expect(duration.fhir.map(d => d.timing?.repeat?.boundsDuration?.code)).toEqual(["min", "min"]);
  expect(duration.fhir.every(d => d.timing?.repeat?.offset === undefined)).toBe(true);
  const members = bounded.meta.canonical.course!.stages[0].administrations;
  expect(members.map(m => m.schedule?.recurrence?.offsetMin)).toEqual([30, 30]);
  expect(members.every(m => !m.schedule?.recurrence?.courseLength)).toBe(true);
});

it.each([
  ["Take 1 tablet ", "before breakfast or dinner less than 30 minutes", "", undefined],
  ["Take 1 tablet ", "before breakfast or dinner about 30 minutes", "", undefined],
  ["กิน 1 เม็ด ", "หลังอาหารเช้าหรือเย็น 15-30 นาที", "", undefined],
  ["Take 1 tablet daily ", "after breakfast or lunch or dinner 15-30 minutes", " for 7 days", 7],
  ["กิน 1 เม็ด ", "หลังอาหารเช้าหรือเย็น 30-60 นาที", " เป็นเวลา 3 วัน", 3]
] as const)("keeps the whole authored timing qualifier in %s%s%s", (stem, phrase, tail, days) => {
  const p = parseSig(stem + phrase + tail);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], timing = m.schedule?.recurrence;
    expect(m.amounts?.[0].quantity?.value).toBe(1);
    expect(m.additionalInstructions?.map(i => i.text)).toEqual([phrase]);
    expect(timing?.anchors).toBeUndefined();
    expect(timing?.offset).toBeUndefined();
    expect(timing?.courseLength?.value).toBe(days);
    if (days) expect(timing?.courseLength?.code ?? timing?.courseLength?.unit).toBe("d");
  }
});

it("retains explicit and week-long course ranges beside a choice", () => {
  for (const [suffix, unit] of [["1-2 weeks", "wk"], ["for 1-2 hours", "h"]]) {
    const p = parseSig("Take 1 tablet before breakfast or dinner " + suffix);
    expect(p.fhir.map(d => d.timing?.repeat?.when)).toEqual([["ACM"], ["ACV"]]);
    for (const d of p.fhir) expect(d.timing?.repeat?.boundsRange).toMatchObject({
      low: { value: 1, code: unit }, high: { value: 2, code: unit }
    });
  }
});

it.each([
  "Take 1 tablet 30 minutes or 1 hour before breakfast or dinner for 5 days",
  "Take 1 tablet before breakfast or dinner 30 minutes or 1 hour for 5 days",
  "กิน 1 เม็ด 30 นาที หรือ 1 ชั่วโมง ก่อนอาหารเช้าหรือเย็น 5 วัน",
  "กิน 1 เม็ด ก่อนอาหารเช้าหรือเย็น 30 นาที หรือ 1 ชั่วโมง 5 วัน"
])("selects each offset and meal independently in %s", source => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["ACV"], ["ACM"], ["ACV"]]);
    expect(members.map(m => m.schedule?.recurrence?.offset)).toEqual([30, 30, 60, 60]);
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(4);
    for (const [index, time] of ["07:30", "17:30", "07:00", "17:00"].entries()) {
      const member = members[index], choice = member.choice!;
      expect(choice.groupId).toBe(members[0].choice?.groupId);
      expect(member.schedule?.recurrence?.courseLength?.value).toBe(5);
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }, limit: 1,
        alternativeChoices: { [choice.groupId]: choice.branchId }
      };
      expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(["2027-01-01T" + time + ":00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 5, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 5, unit: "tab" });
    }
  }
});

it.each(["Take 1 tablet after breakfast and dinner 30 minutes or 1 hour",
  "กิน 1 เม็ด 30 นาที หรือ 1 ชั่วโมง หลังอาหารเช้าและเย็น"])("keeps the conjunction under each offset in %s", source => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir.map(d => d.timing?.repeat)).toMatchObject([
    { when: ["PCM", "PCV"], offset: 30 }, { when: ["PCM", "PCV"], offset: 60 }
  ]);
});

it("limits the offset choice to its own governor", () => {
  const p = parseSig("Take 1 tablet before breakfast or after dinner 30 minutes or 1 hour");
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir.map(d => d.timing?.repeat?.when)).toEqual([["ACM"], ["PCV"], ["PCV"]]);
  expect(p.fhir.map(d => d.timing?.repeat?.offset)).toEqual([undefined, 30, 60]);
});

it("keeps each alternative conditional", () => {
  const p = parseSig("Take 1 tablet before breakfast or lunch 30 minutes or 1 hour as needed");
  const members = p.meta.canonical.course!.stages[0].administrations;
  expect(members).toHaveLength(4);
  expect(members.every(m => m.asNeeded && m.choice)).toBe(true);
  expect(members.map(m => m.schedule?.recurrence?.offset)).toEqual([30, 30, 60, 60]);
});
