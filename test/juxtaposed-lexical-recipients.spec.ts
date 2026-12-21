import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const first = "ทาที่แผลตอนเช้า", second = "ทาที่แขนตอนเที่ยง";
const source = first + " " + second;
const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  eventClock: { MORN: "07:15", NOON: "12:10" }, durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 4
};

function views(parsed: ReturnType<typeof parseSig>) {
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)];
}

it.each([" ", ", ", "; ", ". ", " และ", " แล้ว", " จากนั้น"])(
  "keeps the morning on the uncoded wound across %j", link => {
    const input = first + link + second;
    const parsed = parseSig(input);
    expect(parsed.meta.canonical.clauses.map(c => input.slice(c.site!.range!.start, c.site!.range!.end)))
      .toEqual(["แผล", "แขน"]);
    for (const view of views(parsed)) {
      const fresh = structuredClone(view);
      const stages = importCanonicalCourse(fresh).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(r => [r.target?.text, r.target?.coding?.[0]?.code, r.schedule?.recurrence?.anchors]))
        .toEqual([["wound", undefined, ["MORN"]], ["arm", "53120007", ["NOON"]]]);
      expect(nextDueDoses(fresh, query).map(d => d.slice(0, 16))).toEqual([
        "2027-01-04T07:15", "2027-01-04T12:10", "2027-01-05T07:15", "2027-01-05T12:10"
      ]);
      expect(() => calculateTotalUnits({ dosage: fresh, ...query }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      expect(fresh).toEqual(view);
    }
  });

it.each([
  [source + " ทาที่ขาตอนเย็น ทาที่มือก่อนนอน", ["wound", "arm", "leg", "hand"], ["MORN", "NOON", "EVE", "HS"]],
  [second + " " + first, ["arm", "wound"], ["NOON", "MORN"]],
  [first + " ทาที่ผื่นก่อนนอน", ["wound", "rash"], ["MORN", "HS"]],
  ["Apply to the wound in the morning apply to the arm at noon", ["wound", "arm"], ["MORN", "NOON"]]
] as const)("binds each position to its own target in %s", (input, sites, times) => {
  for (const view of views(parseSig(input))) {
    const rows = importCanonicalCourse(structuredClone(view)).stages[0].administrations;
    expect(rows.map(r => r.target?.text)).toEqual(sites);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual(times.map(t => [t]));
  }
});

it.each(["the wound", "the wounds", "a cup", "the zorb"])(
  "does not infer a new recipient solely from %s", object => {
    const parsed = parseSig("Apply to the wound at 08:00 apply to " + object + " at 12:00.");
    expect(parsed.fhir.map(d => d.site?.text)).toEqual(["wound"]);
  });

it.each(["a cup", "the zorb"])(
  "keeps the authored wound clock while leaving %s unresolved", object => {
    const parsed = parseSig("Apply to the wound at 08:00 apply to " + object + " at 12:00.");
    expect(parsed.meta.leftoverText).toContain(object + " at 12:00");
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(structuredClone(view)).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => [member.target?.text, member.schedule?.recurrence?.clocks]))
        .toEqual([["wound", ["08:00:00"]]]);
    }
  });
