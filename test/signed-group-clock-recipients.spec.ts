import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const pair = ["08:00:00", "20:00:00"];
const negative = "At 08:00 and at 20:00, do not crush or chew";
const next = "Take 2 tablets at 22:00.";
const from = "2027-01-04T00:00:00Z";
const cases = [
  { text: negative + ". " + next },
  { text: negative + "; then take 2 tablets at 22:00." },
  { text: "เวลา 08:00 และเวลา 20:00, ห้ามบดหรือเคี้ยว จากนั้นรับประทาน 2 เม็ดเวลา 22:00" },
  { text: negative + ". At 22:00 and at 23:00 take 2 tablets.", twoPositiveClocks: true },
  { text: negative + ".", noDose: true },
  { text: "At 08:00 and at 20:00, do not crush and do not chew. " + next, separatelySigned: true },
  { text: "At 08:00 and at 20:00. Do not crush or chew. " + next, orphan: "At 08:00 and at 20:00" },
];

it.each(cases)("keeps signed action scope separate from executable recurrences: $text", c => {
  const parsed = parseSig(c.text);
  expect(parsed.meta.leftoverText).toBe(c.orphan);
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(a => [a.predicate.lemma, a.polarity,
      a.args.filter(x => x.role === "time").map(x => x.normalized)])).toEqual([
      ["crush", "negate", c.orphan ? [] : pair], ["chew", "negate", c.orphan || c.separatelySigned ? [] : pair],
    ]);
    expect(graph?.connectorSpans?.filter(link => link.actionEndpoints).map(link =>
      [link.coordination, link.actionEndpoints?.leftActionIndex, link.actionEndpoints?.rightActionIndex])).toEqual([
      [c.separatelySigned ? "conjunction" : "disjunction", 0, 1],
    ]);
    expect(row.amounts?.map(a => a.quantity?.value) ?? []).toEqual(c.noDose ? [] : [2]);
    expect(row.schedule?.recurrence?.clocks ?? []).toEqual(c.noDose ? [] : c.twoPositiveClocks ? ["22:00:00","23:00:00"] : ["22:00:00"]);
    expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual(c.noDose ? [] :
      ["2027-01-04T22:00:00+00:00", c.twoPositiveClocks ? "2027-01-04T23:00:00+00:00" : "2027-01-05T22:00:00+00:00"]);
  }
});
