import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { NOON: "12:10", HS: "22:15" }, limit: 12 };

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)].map(x => structuredClone(x));
}

it.each([
  "ทาที่แผลวันละ 2 ครั้ง ทาที่แขนตอนเที่ยง",
  "ทาที่แผลวันละ 2 ครั้ง, ทาที่แขนตอนเที่ยง",
  "ทาที่แผลวันละ 2 ครั้ง; ทาที่แขนตอนเที่ยง",
  "ทาที่แผลวันละ 2 ครั้ง. ทาที่แขนตอนเที่ยง",
  "ทาที่แผลวันละ 2 ครั้ง และทาที่แขนตอนเที่ยง",
  "Apply to the wound twice daily apply to the arm at noon."
])("keeps both the selected frequency and the independent position in %s", source => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(r => [r.target?.text, r.schedule?.recurrence?.frequency, r.schedule?.recurrence?.anchors]))
      .toEqual([["wound", 2, undefined], ["arm", undefined, ["NOON"]]]);
    const due = nextDueDosesDetailed(input, query).filter(d => d.time < "2027-01-05");
    expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.text]))
      .toEqual([["08:00", "wound"], ["12:10", "arm"], ["20:00", "wound"]]);
  }
});

it("keeps different authored frequencies on two named recipients", () => {
  for (const input of views("ทาที่แขนวันละ 2 ครั้ง ทาที่ขาวันละ 3 ครั้ง")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(r => [r.target?.text, r.schedule?.recurrence?.frequency])).toEqual([["arm", 2], ["leg", 3]]);
    const due = nextDueDosesDetailed(input, query).filter(d => d.time < "2027-01-05");
    expect(due.map(d => d.administration.target?.text).sort()).toEqual(["arm", "arm", "leg", "leg", "leg"]);
  }
});

it("keeps an elapsed interval local to the action selecting that site", () => {
  for (const input of views("ทาที่แผลทุก 8 ชั่วโมง ทาที่แขนก่อนนอน")) {
    const due = nextDueDosesDetailed(input, query).filter(d => d.time < "2027-01-05");
    expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.text]))
      .toEqual([["00:00", "wound"], ["08:00", "wound"], ["16:00", "wound"], ["22:15", "arm"]]);
  }
});

it.each(["apply to a cup", "do not apply to the arm", "apply to the wounds"])(
  "does not infer a second administration from %s", action => {
    const p = parseSig("Apply to the wound twice daily " + action + " at noon.");
    expect(p.fhir.map(d => d.site?.text)).toEqual(["wound"]);
  });

it.each([
  ["th", "หยอดตาขวา ครั้งละ 1 หยด วันละ 4 ครั้ง; หยอดตาซ้าย ครั้งละ 2 หยด วันละ 2 ครั้ง", "๑๐"],
  ["en", "Instill 1 drop into the right eye 4 times daily; instill 2 drops into the left eye 2 times daily", "/"]
] as const)("retains an unfinished ending outside the selected %s doses", (locale, body, ending) => {
  const p = parseSig(body + " " + ending, { locale });
  expect(p.meta.leftoverText).toBe(ending);
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const input = structuredClone(wire);
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => [a.target?.text, a.amounts?.[0]?.quantity?.value, a.schedule?.recurrence?.frequency]))
      .toEqual([["right eye", 1, 4], ["left eye", 2, 2]]);
    const due = nextDueDosesDetailed(input, query).filter(d => d.time < "2027-01-05");
    expect(due.filter(d => d.administration.target?.text === "left eye").map(d => d.time.slice(11, 16)))
      .toEqual(["08:00", "20:00"]);
  }
});
