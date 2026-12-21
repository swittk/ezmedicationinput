import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}
const pref = "Take 1 tablet at the same times", fixed = "Take 3 capsules at 15:00";
it.each([pref + ". " + fixed, fixed + ". " + pref])(
  "keeps an independently timed capsule and leaves the tablet time unresolved: %s", source => {
    for (const input of views(source)) {
      const amounts: [number | undefined, string | undefined][] = [];
      for (const stage of importCanonicalCourse(input).stages) for (const administration of stage.administrations) {
        const q = administration.amounts?.[0]?.quantity;
        amounts.push([q?.value, q?.unit]);
      }
      expect(amounts).toEqual(source === pref + ". " + fixed ? [[1, "tab"], [3, "cap"]] : [[3, "cap"], [1, "tab"]]);
      expect(nextDueDosesDetailed(input, query).map(row =>
        [row.time.slice(11, 16), row.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["15:00", 3], ["15:00", 3], ["15:00", 3]]);
    }
  });

it.each([
  ["Take 2 capsules at those times. Take 3 tablets at the same times.", [2, 3], false],
  ["ทายา 2 กรัม เวลาเดิมทุกวัน. ทายา 3 กรัม เวลาเดิมทุกวัน", [2, 3], true],
] as const)("retains both local amounts and only the written cadence: %s", (source, amounts, daily) => {
  for (const input of views(source)) {
    const got: (number | undefined)[] = [];
    for (const stage of importCanonicalCourse(input).stages) for (const administration of stage.administrations) {
      got.push(administration.amounts?.[0]?.quantity?.value);
      expect(administration.schedule?.recurrence?.frequency).toBe(daily ? 1 : undefined);
    }
    expect(got).toEqual(amounts);
    expect(nextDueDosesDetailed(input, query).map(row => row.administration.amounts?.[0]?.quantity?.value))
      .toEqual(daily ? [2, 3, 2] : []);
  }
});

it("does not displace an actual clock or schedule an otherwise undated dose change", () => {
  const parsed = parseSig("Take 1 tablet at 08:00. Then take 2 tablets at the same times");
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const due = nextDueDosesDetailed(JSON.parse(JSON.stringify(value)), query);
    expect(due[0]?.time.slice(8, 16)).toBe("01T08:00");
    expect(due[0]?.administration.amounts?.[0]?.quantity?.value).toBe(1);
    expect(due.some(row => row.administration.amounts?.[0]?.quantity?.value === 2)).toBe(false);
  }
});

it("a stated two-day predecessor still licenses the dated replacement", () => {
  for (const input of views("Take 1 tablet at 08:00 for 2 days. Then take 2 tablets at the same times"))
    expect(nextDueDosesDetailed(input, query).map(row =>
      [row.time.slice(8, 16), row.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["01T08:00", 1], ["02T08:00", 1], ["03T08:00", 2]]);
});
