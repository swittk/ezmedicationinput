import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 8,
  eventClock: { MORN: "07:00", EVE: "18:00", HS: "22:00" } };

it.each([
  ["Apply to the right arm in the morning and evening apply to the left arm on Tuesday.",
    "right arm", "left arm", "tue", "05"],
  ["หยอดตาขวาตอนเช้าและตอนเย็น หยอดตาซ้ายวันศุกร์.",
    "right eye", "left eye", "fri", "08"],
  ["ทาที่แขนขวาตอนเช้าและตอนเย็น ทาที่แขนซ้าย.",
    "right arm", "left arm", undefined, "04"]
] as const)("keeps the fronted evening and any weekday on the second site in %s", (source, first, second, day, date) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const view = JSON.parse(JSON.stringify(data));
    const { stages, instruction } = importCanonicalCourse(view);
    expect(instruction).toBe(source);
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations.map(a => [a.target?.text, a.schedule?.recurrence?.anchors,
      a.schedule?.recurrence?.dayOfWeek, a.amounts?.length ?? 0])).toEqual([
      [first, ["MORN"], undefined, 0], [second, ["EVE"], day && [day], 0]
    ]);
    const due = nextDueDosesDetailed(view, query);
    expect(due[0].time.slice(0, 16)).toBe("2027-01-04T07:00");
    expect(due.find(d => d.administration.target?.text === second)?.time.slice(0, 16))
      .toBe(`2027-01-${date}T18:00`);
  }
});

it.each([
  "Apply to the right arm in the morning and evening apply to the left arm at bedtime.",
  "ทาที่แขนขวาตอนเช้าและตอนเย็น ทาที่แขนซ้ายก่อนนอน."
])("does not move evening onto an independently timed site in %s", source => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.meta.canonical.course!.stages[0].administrations.map(a =>
    [a.target?.text, a.schedule?.recurrence?.anchors])).toEqual([
    ["right arm", ["MORN", "EVE"]], ["left arm", ["HS"]]
  ]);
});

it.each([
  "Apply to the right arm in the morning or apply to the left arm in the evening.",
  "ทาที่แขนขวาตอนเช้า หรือทาที่แขนซ้ายตอนเย็น."
])("does not make alternative sites simultaneous in %s", source => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  expect(() => nextDueDosesDetailed(p.fhirNext, query))
    .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
});
