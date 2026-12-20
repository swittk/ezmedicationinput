import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const query = { orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z", timeZone: "UTC", limit: 5 };
const first = "10-21T08:00", second = "10-21T08:30";

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText ?? "").toBe("");
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]
    .map(view => importCanonicalCourse(JSON.parse(JSON.stringify(view))));
}

describe("a measured posterior interval selects its preceding occurrence", () => {
  it.each([
    ["Take 1 tablet at 08:00 and 30 minutes later take 2 tablets.", [first, second]],
    ["Take 1 tablet at 08:00 then 30 minutes later take 2 tablets.", [first, second]],
    ["Take 1 tablet at 08:00. 30 minutes later take 2 tablets.", [first, second]],
    ["Take 1 tablet at 08:00, 30 minutes later inject 2 mL.", [first, second]],
    ["Take 1 tablet at 08:00 and 30 minutes later take 2 tablets at 08:30.", [first, second]],
    ["Take 1 tablet at 23:45 and 30 minutes later take 2 tablets at 00:15.", ["10-21T23:45", "10-22T00:15"]],
    ["Take 1 tablet at 08:00 and 48 hours later take 2 tablets at 08:00.", [first, "10-23T08:00"]],
    ["Take 1 tablet and 30 minutes later take 2 tablets.", ["10-21T01:00", "10-21T01:30"]],
    ["Take 1 tablet now then take 2 tablets 30 minutes later.", ["10-21T01:00", "10-21T01:30"]],
    ["Take 1 tablet at 08:00 and 30 minutes later take 2 tablets, then 1 hour later inject 3 mL.", [first, second, "10-21T09:30"]]
  ] as const)("preserves the complete authored sequence: %s", (source, times) => {
    for (const v of views(source)) {
      const members = v.stages.flatMap(stage => stage.administrations);
      expect(members.map(a => a.amounts?.[0]?.quantity?.value)).toEqual(times.length === 3 ? [1, 2, 3] : [1, 2]);
      if (source.includes("inject")) expect(members[members.length - 1].amounts?.[0]?.quantity?.unit).toBe("mL");
      expect(nextDueDosesDetailed(v, query).map(x => x.time.slice(5, 16))).toEqual(times);
    }
  });

  it.each([
    ["Take 1 tablet daily at 08:00 and 30 minutes later take 2 tablets.",
      [first, second, "10-22T08:00", "10-22T08:30", "10-23T08:00"]],
    ["Take 1 tablet daily at 08:00 and 30 minutes later take 2 tablets at 08:30.",
      [first, second, "10-22T08:00", "10-22T08:30", "10-23T08:00"]],
    ["Take 1 tablet every Monday at 08:00 then 30 minutes later take 2 tablets.",
      ["10-26T08:00", "10-26T08:30", "11-02T08:00", "11-02T08:30", "11-09T08:00"]]
  ] as const)("keeps the paired delay inside a recurring series: %s", (source, times) => {
    for (const v of views(source))
      expect(nextDueDosesDetailed(v, query).map(x => x.time.slice(5, 16))).toEqual(times);
  });

  it.each([
    ["daily at 08:00", "", ["10-21T08:00", "10-21T08:30", "10-21T09:30", "10-21T10:00", "10-22T08:00"]],
    ["every Monday at 08:00", "", ["10-26T08:00", "10-26T08:30", "10-26T09:30", "10-26T10:00", "11-02T08:00"]],
    ["daily at 23:50", "", ["10-21T23:50", "10-22T00:20", "10-22T01:20", "10-22T01:50", "10-22T23:50"]],
    ["daily at 08:00", " at 09:30", ["10-21T08:00", "10-21T08:30", "10-21T09:30", "10-21T10:00", "10-22T08:00"]]
  ] as const)("each delay starts at the preceding occurrence, not the start of the %s series (target: %s)", (when, clock, times) => {
    for (const v of views("Take 1 tablet " + when + ", then 30 minutes later take 2 tablets, then 1 hour later inject 3 mL" +
        clock + ", then 30 minutes later take 4 tablets.")) {
      const due = nextDueDosesDetailed(v, query);
      expect(due.map(x => x.time.slice(5, 16))).toEqual(times);
      expect(due.map(x => x.administration.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3, 4, 1]);
      expect(due[2].administration.amounts?.[0]?.quantity?.unit).toBe("mL");
    }
  });

  it("does not schedule a contradictory target clock relative to the wrong earlier dose", () => {
    for (const v of views("Take 1 tablet daily at 08:00, then 30 minutes later take 2 tablets, then 1 hour later inject 3 mL at 09:00.")) {
      const members = v.stages.flatMap(stage => stage.administrations);
      expect(members.map(x => x.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3]);
      expect(members[2].additionalInstructions?.map(x => x.text)).toEqual(expect.arrayContaining(["1 hour later", "at 09:00"]));
      expect(nextDueDosesDetailed(v, query).map(x => x.administration.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 1, 2, 1]);
    }
  });

  it.each([
    ["If dizzy, take 1 tablet at 08:00 then 30 minutes later inject 2 mL.", [2], [1], [1, 1, 1, 1, 1]],
    ["Take 1 tablet daily at 08:00 if dizzy for 3 days then 30 minutes later take 2 tablets.", [2], [1], [1, 1, 1]],
    ["Take 1 tablet daily at 08:00 if dizzy. 30 minutes later inject 2 mL.", [2], [1], [1, 1, 1, 1, 1]],
    ["Take 1 tablet daily at 08:00 then 30 minutes later take 2 tablets if dizzy, then 1 hour later inject 3 mL.", [3], [2], [1, 2, 1, 2, 1]],
    ["Take 1 tablet daily at 08:00 if needed, then 30 minutes later inject 2 mL, then 1 hour later take 3 tablets.", [2, 3], [1], [1, 1, 1, 1, 1]],
    ["Take 1 tablet daily at 08:00 if needed, then 30 minutes later inject 2 mL. Take 3 tablets daily at 15:00.", [2], [1], [1, 3, 1, 3, 1]],
    ["Take 1 tablet daily at 08:00 if dizzy, then inject 2 mL daily at 15:00.", [], [1], [1, 2, 1, 2, 1]]
  ] as const)("does not treat an optional predecessor's scheduled time as an observed administration: %s", (source, pending, optional, due) => {
    for (const v of views(source)) {
      const members = v.stages.flatMap(stage => stage.administrations);
      const value = (a: typeof members[number]) => a.amounts?.[0]?.quantity?.value;
      expect(members.filter(a => a.asNeeded).map(value)).toEqual(optional);
      expect(members.filter(a => a.provisionalSchedule).map(value)).toEqual(pending);
      for (const a of members) if (a.provisionalSchedule) {
        expect(a.schedule).toBeUndefined();
        expect(a.additionalInstructions?.some(x => x.text === (value(a) === 2 ? "30 minutes later" : "1 hour later"))).toBe(true);
      }
      expect(nextDueDosesDetailed(v, query).map(x => value(x.administration))).toEqual(due);
      if (source.includes("15:00")) expect(nextDueDosesDetailed(v, query)[1].time.slice(11, 16)).toBe("15:00");
    }
  });

  it("does not turn one optional successor into a recurring dose", () => {
    for (const v of views("Take 1 tablet at 08:00 and 30 minutes later take 2 tablets if dizzy.")) {
      const due = nextDueDosesDetailed(v, query);
      expect(due.map(x => [x.time.slice(5, 16), !!x.administration.asNeeded])).toEqual([[first, false], [second, true]]);
    }
  });

  it("retains conflicting stated times as provisional rather than emitting a fabricated clock", () => {
    for (const v of views("Take 1 tablet at 08:00 and 30 minutes later take 2 tablets at 12:00.")) {
      const both = v.stages.flatMap(s => s.administrations);
      expect(both.map(x => x.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(both[1].additionalInstructions?.map(x => x.text)).toEqual(expect.arrayContaining(["30 minutes later", "at 12:00"]));
      expect(nextDueDosesDetailed(v, query).map(x => x.time.slice(5, 16))).toEqual([first]);
    }
  });

  it("does not treat either OR choice as the other's preceding administration", () => {
    for (const v of views("Take 1 tablet at 08:00 OR 30 minutes later take 2 tablets.")) {
      const members = v.stages.flatMap(s => s.administrations);
      expect(members.map(x => x.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(() => nextDueDosesDetailed(v, query)).toThrow(/choose one branch/i);
    }
  });

  it("still supports a standalone deictic interval relative to the supplied order time", () => {
    for (const v of views("30 minutes later take 2 tablets."))
      expect(nextDueDosesDetailed(v, query).map(x => x.time.slice(5, 16))).toEqual(["10-21T01:30"]);
  });
});

it("keeps every explicitly measured predecessor across midnight and unrelated registered vocabulary", () => {
  const entries: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "unrelated-ward-task-" + i;
    entries[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  for (const options of [undefined, { instructionActionMap: entries }]) {
    for (const length of [2, 8, 32]) {
      const clauses = ["Take 1 tablet at 23:50"], expected = [[Date.parse("2026-10-21T23:50Z"), 1]];
      for (let i = 1; i <= length; i++) {
        const delay = 15 + 5 * (i % 5), amount = i % 7 + 1;
        clauses.push(delay + " minutes later take " + amount + " tablets");
        expected.push([expected[i - 1][0] + delay * 60_000, amount]);
      }
      const parsed = parseSig(clauses.join(", then ") + ".", options);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
        const imported = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
        const doses = nextDueDosesDetailed(imported, { orderedAt: "2026-10-21T00:00Z",
          from: "2026-10-21T00:00Z", timeZone: "UTC", limit: length + 3 });
        expect(doses.map(dose => [Date.parse(dose.time), dose.administration.amounts?.[0].quantity?.value])).toEqual(expected);
      }
    }
  }
}, 30_000);
