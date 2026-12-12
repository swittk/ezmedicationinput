import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, parseSigAsync, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = {
  orderedAt: from, from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "07:00", HS: "22:00" }, limit: 20
};
const start = "Apply 1 g to the left calf and 2 g to the right";
const course = " at bedtime for 3 days.";
const left = { text: "left calf", i18n: { th: "น่องซ้ายที่กำหนด" } };
const right = { text: "right gastrocnemius", coding: { system: "urn:clinic", code: "calf-r" } };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)].map(v => fresh(v));
}

it.each(["", " calf"])("keeps the selected clinic code and shared bedtime for right%s", suffix => {
  const source = start + suffix + course;
  const options = { siteCodeMap: { "left calf": left, "right calf": right } };
  const before = JSON.stringify(options), p = parseSig(source, options);
  expect(JSON.stringify(options)).toBe(before);
  const site = p.meta.canonical.clauses[1].site!;
  expect(source.slice(site.range!.start, site.range!.end)).toBe("right" + suffix);
  for (const dosage of views(p)) {
    const saved = JSON.stringify(dosage);
    const doses = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(doses.map(a => a.target?.text)).toEqual(["left calf", right.text]);
    expect(doses[0].target?.coding).toBeUndefined();
    expect(doses[1].target?.coding?.[0]).toMatchObject(right.coding);
    expect(doses.map(a => a.schedule?.recurrence?.anchors)).toEqual([["HS"], ["HS"]]);
    const events = nextDueDosesDetailed(dosage, week);
    expect(events.map(e => e.time)).toEqual(nextDueDoses(dosage, week));
    expect(events.map(e => [e.time.slice(8, 16), e.administration.amounts[0].quantity?.value,
      e.administration.target?.text])).toEqual(["04", "05", "06"].flatMap(day => [
        [day + "T22:00", 1, "left calf"], [day + "T22:00", 2, right.text]
      ]));
    expect(calculateTotalUnits({ dosage, ...week })).toMatchObject({ totalUnits: 9, unit: "g" });
    expect(JSON.stringify(dosage)).toBe(saved);
  }
});

it("retains the uncoded custom target after the short side", () => {
  const p = parseSig(start, { siteCodeMap: { "right calf": { text: "custom right calf" } } });
  for (const dosage of views(p)) {
    const doses = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(doses.map(a => [a.target?.text, a.amounts?.[0].quantity?.value]))
      .toEqual([["left calf", 1], ["custom right calf", 2]]);
    expect(doses[1].target?.coding).toBeUndefined();
  }
});

it("keeps the short authored span on the expanded request and respects an exact selection", async () => {
  const calls: string[][] = [];
  const p = await parseSigAsync(start, {
    siteCodeMap: { "left calf": left },
    siteCodeResolvers: async request => {
      calls.push([request.text, request.canonical, start.slice(request.range!.start, request.range!.end)]);
      return right;
    }
  });
  expect(calls).toEqual([["right", "right calf", "right"]]);
  expect(p.meta.canonical.clauses[1].site?.coding).toMatchObject(right.coding);
  const selected = parseSig(start, {
    siteCodeMap: { "left calf": left, "right calf": right },
    siteCodeSelections: [{ text: "right", resolution: { text: "designated region" } }],
    siteCodeResolvers: () => { throw new Error("unexpected lookup"); }
  });
  expect(selected.meta.canonical.clauses[1].site?.text).toBe("designated region");
  expect(selected.meta.canonical.clauses[1].site?.coding).toBeUndefined();
});

it("keeps both local times when the first measured dose already owns its morning", () => {
  const p = parseSig("Apply 1 g to the left calf in the morning and 2 g to the right" + course,
    { siteCodeMap: { "left calf": left, "right calf": right } });
  for (const dosage of views(p)) {
    const events = nextDueDosesDetailed(dosage, week);
    expect(events.map(e => [e.time.slice(11, 16), e.administration.target?.text]))
      .toEqual([1, 2, 3].flatMap(() => [["07:00", "left calf"], ["22:00", right.text]]));
  }
});

it.each([
  ["Instill 1 drop into the left eye and 2 drops into the right at bedtime for 3 days.", "HS"],
  ["Spray 1 puff into the left nostril and 2 puffs into the right at bedtime for 3 days.", "HS"],
  ["Apply 1 g to the left calf and 2 g to the right calf in the morning for 3 days.", "MORN"],
  ["ทา 1 กรัมที่น่องซ้าย และ 2 กรัมที่น่องขวาก่อนนอน นาน 3 วัน", "HS"]
])("selects the shared event across two measured recipients in %s", (source, event) => {
  for (const dosage of views(parseSig(source))) {
    const doses = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(doses.map(a => a.schedule?.recurrence?.anchors)).toEqual([[event], [event]]);
    expect(doses.map(a => a.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(nextDueDosesDetailed(dosage, week)).toHaveLength(6);
    expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(9);
  }
});
