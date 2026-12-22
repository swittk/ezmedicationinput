import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4,
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } },
  eventClock: { CM: "08:00", CV: "20:00" } };

it.each([
  ["Dissolve 1 tablet in water then drink immediately 30 minutes before breakfast and before dinner", undefined],
  ["Dissolve 1 tablet in water then drink 30 minutes before breakfast and before dinner immediately", undefined],
  ["ละลาย 1 เม็ดในน้ำ แล้วดื่ม 30 นาทีก่อนอาหารเช้าและก่อนอาหารเย็นทันที", undefined],
  ["ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที 30 นาทีก่อนอาหารเช้าและก่อนอาหารเย็น", undefined],
  ["Dissolve 1 tablet in water and drink immediately 30 minutes before exercise BID", "exercise"],
  ["Dissolve 1 tablet in water and drink immediately 30 minutes before dialysis BID", "dialysis-procedure"],
  ["Dissolve 1 tablet in water and drink 30 minutes before dialysis immediately BID", "dialysis-procedure"],
  ["ละลาย 1 เม็ดในน้ำ แล้วดื่ม 30 นาทีก่อนฟอกไตทันที วันละ 2 ครั้ง", "dialysis-procedure"],
  ["ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที 30 นาทีก่อนฟอกไต วันละ 2 ครั้ง", "dialysis-procedure"]
] as const)("keeps one prepared dose and local immediacy in %s", (source, activity) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
    const input = JSON.parse(JSON.stringify(data));
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [row] = members;
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    const actions = row.syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(a => a.predicate.lemma)).toEqual(["dissolve", "drink"]);
    const use = actions[1].args;
    expect(use.filter(a => a.role === "time" && a.conceptId === "immediacy")).toHaveLength(1);
    const timing = row.schedule?.recurrence;
    expect(timing?.courseLength).toBeUndefined();
    if (activity) {
      expect(timing).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(timing?.anchors).toBeUndefined();
      expect(timing?.activityTiming).toBeUndefined();
      expect(use.find(a => a.role === "activity")).toMatchObject({ conceptId: activity, relation: "before" });
      expect(use.find(a => a.role === "duration")).toMatchObject({
        relation: "before", quantity: { value: 30, unit: "min" }
      });
    } else expect(timing).toMatchObject({ anchors: ["ACM", "ACV"], offset: 30 });
    const hours = activity ? ["08:00", "20:00"] : ["07:30", "19:30"];
    expect(nextDueDoses(input, query)).toEqual(["01", "02"].flatMap(day =>
      hours.map(hour => `2027-01-${day}T${hour}:00+00:00`)));
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 4, unit: "tab" });
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text.match(/immediately|ทันที/gu)).toHaveLength(1);
      expect(text).toContain("30");
      expect(text).toMatch(/before|ก่อน/u);
    }
  }
});

it.each(["Dissolve 1 tablet in water then drink immediately", "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที"])(
  "keeps Immediate as the only administration trigger in %s", source => {
    const p = parseSig(source);
    const [row] = p.meta.canonical.course!.stages[0].administrations;
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(nextDueDoses(p.fhirNext, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
  });

it.each([
  "Dissolve 1 tablet in water then drink immediately 15 minutes after breakfast and after dinner",
  "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที 15 นาทีหลังอาหารเช้าและหลังอาหารเย็น"
])("preserves the direction of both displaced meals in %s", source => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  const [row] = p.meta.canonical.course!.stages[0].administrations;
  expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
  expect(row.schedule?.recurrence).toMatchObject({ anchors: ["PCM", "PCV"], offset: 15 });
  expect(nextDueDoses(p.fhirNext, { ...query, limit: 2 }))
    .toEqual(["2027-01-01T08:15:00+00:00", "2027-01-01T20:15:00+00:00"]);
});
