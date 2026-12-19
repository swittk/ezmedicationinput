import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const points = ["07:00", "12:00", "19:00"];
const prefix = points.map(t => "at " + t).join(" and ");
const from = "2027-01-04T00:00:00Z";

it.each([
  { src: prefix + ", do not take 1 tablet; then take 2 tablets at 22:00 on Mondays.", negative: points, monday: true },
  { src: prefix + ". Do not take 1 tablet. Take 2 tablets at 22:00.", negative: [], leftover: prefix },
  { src: "เวลา 07:00 และเวลา 12:00 และเวลา 19:00, ห้ามรับประทาน 1 เม็ด จากนั้นรับประทาน 2 เม็ดเวลา 22:00", negative: points },
  { src: prefix + " do not take 1 tablet then take 2 tablets at 22:00.", negative: points }
])("preserves each Clock's recipient and the independent calendar after transport: $src", ({ src, negative, monday, leftover }) => {
  const p = parseSig(src);
  expect(p.meta.leftoverText).toBe(leftover);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const wire = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(r => r.amounts?.map(v => v.quantity?.value) ?? [])).toEqual([2]);
    const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).filter(a => a.polarity === "negate");
    expect(actions).toHaveLength(1);
    expect(actions[0].args.find(a => a.role === "amount")?.quantity?.value).toBe(1);
    expect(actions[0].args.filter(a => a.role === "time").map(a => a.normalized)).toEqual(negative.map(t => t + ":00"));
    expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([
      "2027-01-04T22:00:00+00:00", "2027-01-" + (monday ? "11" : "05") + "T22:00:00+00:00"
    ]);
  }
});

it.each([
  { tail: "instill 2 drops in the left eye at 22:00.", shape: { target: { text: "left eye" }, schedule: { recurrence: { clocks: ["22:00:00"] } } } },
  { tail: "take 2 tablets as needed for pain at 22:00.", shape: { asNeeded: true, schedule: { recurrence: { clocks: ["22:00:00"] } } } },
  { tail: "take 2 tablets 30 minutes before dinner.", shape: { schedule: { recurrence: { anchors: ["ACV"], offset: 30 } } } }
])("does not capture a following administration's own modifiers: $tail", ({ tail, shape }) => {
  const p = parseSig(prefix + ", do not take 1 tablet; then " + tail);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const w of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(w))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject(shape);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(2);
    expect(rows[0].syntax?.instructionGraph?.actions.filter(a => a.polarity === "negate")
      .flatMap(a => a.args.filter(x => x.role === "time").map(x => x.normalized))).toEqual(points.map(t => t + ":00"));
  }
});

it("retains the unconsumed source after the signed argument", () => {
  const tail = "; then apply unknown-quartz for 2 days";
  const p = parseSig(prefix + ", do not take 1 tablet" + tail + ".");
  expect(p.meta.leftoverText).toBe(tail);
  expect(p.meta.canonical.course!.stages.flatMap(s => s.administrations)
    .flatMap(a => a.amounts ?? [])).toEqual([]);
});
