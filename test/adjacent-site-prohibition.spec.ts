import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const day = { orderedAt: from, from, timeZone: "UTC", limit: 4,
  eventClock: { MORN: "07:15", EVE: "19:30", HS: "21:45" } };

it.each([
  ["Apply to the forehead at bedtime do not apply to the eyelids in the morning.",
    "forehead", ["21:45"], "the eyelids", "the morning"],
  ["หยอดตาขวาเช้าเย็น ห้ามหยอดตาซ้ายก่อนนอน.",
    "right eye", ["07:15", "19:30"], "ตาซ้าย", "นอน"],
  ["Apply to the left arm at 08:00 do not apply to the right arm at 20:00",
    "left arm", ["08:00"], "the right arm", "20:00"],
  ["ทาที่แขนซ้ายเช้า ห้ามทาที่แขนขวาก่อนนอน", "left arm", ["07:15"], "แขนขวา", "นอน"],
  ["Apply to the left arm at 08:00; do not apply to the right arm at 20:00.",
    "left arm", ["08:00"], "the right arm", "20:00"]
] as const)("keeps the separate warning's site and time off the treatment in %s",
  (source, site, times, prohibited, time) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const data of [p.meta.canonical.course, p.fhir, p.fhirNext,
      toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
      const view = JSON.parse(JSON.stringify(data));
      const { stages, instruction } = importCanonicalCourse(view);
      expect(instruction).toBe(source);
      const rows = stages.flatMap(s => s.administrations);
      expect(rows.map(a => a.target?.text)).toEqual([site]);
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
        { polarity: "negate", args: [{ role: "site", text: prohibited }, { role: "time", text: time }] }
      ]);
      const due = nextDueDosesDetailed(view, day).filter(d => d.time < "2027-01-05");
      expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.text]))
        .toEqual(times.map(t => [t, site]));
    }
  });

it.each(["Do not apply to the eyelids in the morning.", "ห้ามทาที่แขนขวาก่อนนอน."])(
  "does not schedule a negative command alone in %s", source => {
    const p = parseSig(source);
    const rows = p.meta.canonical.course!.stages.flatMap(s => s.administrations);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ polarity: "negate" }]);
    expect(nextDueDosesDetailed(p.fhirNext, day)).toEqual([]);
  });

it("keeps the positive daily clock independent of a warning about a different site on Monday", () => {
  const source = "Apply to the left arm at 08:00 do not apply to the right arm on Monday.";
  const p = parseSig(source);
  expect(importCanonicalCourse(p.fhirNext).instruction).toBe(source);
  expect(nextDueDosesDetailed(p.fhirNext, day).slice(0, 2).map(d => [d.time.slice(0, 16), d.administration.target?.text]))
    .toEqual([["2027-01-04T08:00", "left arm"], ["2027-01-05T08:00", "left arm"]]);
});

it("keeps a following condition attached to its own warning", () => {
  const source = "Apply to the left arm at 08:00 do not apply to the right arm at 20:00 if rash.";
  const p = parseSig(source);
  const rows = p.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  const warning = rows.flatMap(row => row.syntax?.instructionGraph ?? [])
    .find(graph => graph.actions?.some(action => action.polarity === "negate"));
  expect(warning?.actions).toMatchObject([{ polarity: "negate",
    args: [{ role: "site", text: "the right arm" }, { role: "time", text: "20:00" }] }]);
  expect(warning?.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { text: "rash" } }]);
});
