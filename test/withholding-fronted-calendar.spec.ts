import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { orderedAt: from, from, timeZone: "UTC", limit: 20,
  eventClock: { MORN: "07:15", EVE: "19:30", ACM: "07:30", PCM: "08:30" } };
const days = ["04", "05", "06", "07", "08", "09", "10"];
const exceptFriday = days.filter(day => day !== "08");

function check(source: string, expected: string[], site?: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.target?.text).toBe(site);
      expect(row.amounts?.[0]?.quantity?.value).toBe(1);
    }
    const due = nextDueDosesDetailed(dosage, week).filter(d => d.time < "2027-01-11");
    expect(due.map(d => d.time.slice(8, 16))).toEqual(expected.slice().sort());
  }
}

it.each([", ", " ", "; ", ". "])("keeps the weekday and its daypart inside the warning after %j", separator => {
  const warning = "on Friday morning skip the dose before breakfast.";
  check("Take 1 tablet" + separator + warning, []);
  check("Take 1 tablet every morning" + separator + warning, exceptFriday.map(day => day + "T07:15"));
});

it("excludes the matching position without creating a second morning dose", () => {
  check("Take 1 tablet before breakfast and 1 tablet after breakfast, on Friday morning skip the dose before breakfast.",
    exceptFriday.map(day => day + "T07:30").concat(days.map(day => day + "T08:30")));
  check("Take 1 tablet every morning and evening on Friday skip the morning dose.",
    exceptFriday.map(day => day + "T07:15").concat(days.map(day => day + "T19:30")));
});

it("retains the dose and site of a Thai administration before a weekday warning", () => {
  check("หยอดตาขวา 1 หยดทุกเช้า, วันศุกร์งดหยอดยา.", exceptFriday.map(day => day + "T07:15"), "right eye");
  check("รับประทาน 1 เม็ด ทุกเช้า วันศุกร์งดมื้อเช้า.", exceptFriday.map(day => day + "T07:15"));
});

it("keeps a separately quantified or coordinated positive calendar", () => {
  check("Take 1 tablet on Mondays, on Tuesday skip the dose.", ["04T00:00"]);
  check("Take 1 tablet every Monday morning, skip the dose if dizzy.", ["04T07:15"]);
  check("Take 1 tablet every morning on Mondays and Fridays skip the morning dose on Friday.", ["04T07:15"]);
});

it("does not replace a standing dose when the warning names a different time", () => {
  const p = parseSig("Take 1 tablet every morning, on Friday skip the dose before breakfast.");
  expect(p.meta.leftoverText).toContain("skip the dose before breakfast");
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    const due = nextDueDosesDetailed(dosage, week).filter(d => d.time < "2027-01-11");
    expect(due.map(d => [d.time.slice(8, 16), d.administration.amounts?.[0]?.quantity?.value]))
      .toEqual(days.map(day => [day + "T07:15", 1]));
  }
});
