import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-12-05T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3,
  eventClock: { MORN: "08:00", HS: "22:00" }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Take 1 tablet in the morning except Saturday or at bedtime except Sunday for 2 days", "22:00", false],
  ["Take 1 tablet BID in the morning except Saturday or at bedtime except Sunday for 2 days", "22:00", true],
  ["Dissolve 1 tablet in water and drink in the morning except Saturday or at bedtime except Sunday for 2 days", "22:00", false],
  ["Dissolve 1 tablet in water and drink at 08:00 except on Saturday or at 18:30 except on Sunday for 2 days", "18:30", false],
  ["รับประทาน 1 เม็ด เวลา 08:00 น. ยกเว้นวันเสาร์ หรือเวลา 18:30 น. ยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน", "18:30", false]
] as const)("preserves both alternatives and their own weekday exclusions in %s", (source, evening, counted) => {
  const p = parseSig(source);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(view);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      const choice = member.choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(input, options)).toEqual([
        index ? "2026-12-05T" + evening + ":00+00:00" : "2026-12-06T08:00:00+00:00"
      ]);
      const total = () => calculateTotalUnits({ ...options, dosage: input });
      if (counted && !index) expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
      else expect(total().totalUnits).toBe(1);
    }
  }
});

// The raw “A or B and C or D” does not uniquely specify grouping. It
// still specifies four measured clock positions: none may disappear or
// change Amount. Explicit normalized grouping must preserve the reading.
it("retains every original clock and its borrowed dose across a mixed coordination", () => {
  const source = "Take 1 tablet at 08:00 or at 10:00 and take 2 tablets at 15:00 or at 20:00.";
  const tokens = ["08:00", "10:00", "15:00", "20:00"];
  const amounts = [1, 1, 2, 2];
  const observed = (input: string) => {
    const parsed = parseSig(input);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const views = [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext,
      toFhirR5Dosages(parsed.fhirNext)];
    const readings = new Set<string>(), labels = new Set<string>();
    for (const view of views) {
      const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      const groups = new Map<string, Set<string>>();
      for (const row of rows) for (let c = row.choice; c; c = c.nested) {
        let group = groups.get(c.groupId);
        if (!group) groups.set(c.groupId, group = new Set());
        group.add(c.branchId);
      }
      let choices: Record<string, string>[] = [{}];
      for (const [id, branches] of groups) choices = choices.flatMap(v => [...branches].map(b => ({ ...v, [id]: b })));
      const patterns = new Set<string>();
      for (const alternativeChoices of choices) {
        const q = { ...query, limit: 8, alternativeChoices };
        const points = nextDueDosesDetailed(view, q).filter(x => x.time.startsWith("2026-12-05"));
        let pattern = "", units = 0;
        for (const point of points) {
          const pos = tokens.indexOf(point.time.slice(11, 16));
          expect(pos).toBeGreaterThanOrEqual(0);
          expect(point.administration.amounts?.[0]?.quantity?.value).toBe(amounts[pos]);
          pattern += "ABCD"[pos];
          units += amounts[pos];
        }
        expect(calculateTotalUnits({ ...q, dosage: view }).totalUnits).toBe(units * 2);
        patterns.add(pattern);
      }
      readings.add([...patterns].sort().join("/"));
      for (const locale of ["en", "th"] as const) labels.add(formatSig(view, "long", { locale, realizationMode: "normalized" }));
    }
    expect(readings.size).toBe(1);
    return { reading: [...readings][0], labels };
  };
  const { reading, labels } = observed(source);
  expect(["AC/AD/BC/BD", "AC/BC/D", "A/BC/D", "A/BC/BD"]).toContain(reading);
  for (const label of labels) expect(observed(label).reading).toBe(reading);
});

it("keeps the last two clocks paired with their own amount after a separate measured choice", () => {
  const parsed = parseSig("Take 1 tablet at 08:00 or take 2 tablets at 12:00 and take 3 tablets at 14:00 or at 19:00.");
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  const schedules = [0, 1].flatMap(i => [2, 3].map(j => {
    const first = rows[i].choice!, second = rows[j].choice!;
    const alternativeChoices = { [first.groupId]: first.branchId, [second.groupId]: second.branchId };
    const times = nextDueDoses(dosage, { ...query, alternativeChoices })
      .filter(t => t.startsWith("2026-12-05")).map(t => t.slice(11, 16));
    const { totalUnits } = calculateTotalUnits({ dosage, ...query, alternativeChoices });
    return [times, totalUnits];
  }));
  expect(schedules).toEqual([
    [["08:00", "14:00"], 8], [["08:00", "19:00"], 8],
    [["12:00", "14:00"], 10], [["12:00", "19:00"], 10]
  ]);
});
