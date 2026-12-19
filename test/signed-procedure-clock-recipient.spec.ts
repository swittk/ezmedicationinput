import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const pair = ["08:00:00", "20:00:00"];
const provider: ParseOptions = { instructionActionMap: { lavage: { code: "clinic-lavage",
  display: "Lavage", semanticClass: "rinse", procedural: true, argumentParser: "object-time", realizer: "object-time" } } };
const from = "2027-01-04T00:00:00Z";
const variants = [
  { src: "At 8 am and at 8 pm, never crush. Take 2 tablets at 22:00.", clocks: pair, head: "crush" },
  { src: "At 08:00 and at 20:00, do not rinse the mouth unless dizzy; then take 2 tablets at 22:00.", clocks: pair, head: "rinse", site: "mouth", unless: "dizzy" },
  { src: "At 08:00, do not rinse the mouth then take 2 tablets at 22:00.", clocks: pair.slice(0, 1), head: "rinse", site: "mouth" },
  { src: "At 08:00 and at 20:00, do not lavage the preparation then take 2 tablets at 22:00.", clocks: pair, head: "clinic-lavage", options: provider, object: "the preparation" },
  { src: "เวลา 08:00 และเวลา 20:00, ห้ามบด จากนั้นรับประทาน 2 เม็ดเวลา 22:00", clocks: pair, head: "crush" },
  { src: "At 08:00 and at 20:00. Never crush. Take 2 tablets at 22:00.", clocks: [], head: "crush", leftover: "At 08:00 and at 20:00" },
  { src: "At 08:00 or at 20:00, never crush then take 2 tablets at 22:00.", disjunction: "At 08:00 or at 20:00", head: "crush" }
];

it.each(variants)("attaches the Clock to its signed procedure, not the following measured recipient: $src", c => {
  const r = parseSig(c.src, c.options);
  expect(r.meta.leftoverText).toBe(c.leftover);
  for (const value of [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]) {
    const wire = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.amounts?.map(a => a.quantity?.value)).toEqual([2]);
    const warnings = graph?.actions.filter(a => a.polarity === "negate") ?? [];
    expect(warnings.map(f => f.predicate.lemma)).toEqual([c.head]);
    const args = warnings[0].args, time = args.filter(a => a.role === "time");
    if (c.disjunction) {
      expect(time).toHaveLength(1);
      expect(time[0]).toMatchObject({ text: c.disjunction, authoredPhrase: true });
    } else expect(time.map(a => a.normalized)).toEqual(c.clocks);
    if (c.site) expect(args.find(a => a.role === "site")?.normalized).toBe(c.site);
    if (c.object) expect(args.find(a => a.role === "object")?.text).toBe(c.object);
    if (c.unless) {
      expect(graph?.relations?.some(v => v.kind === "unless" && v.condition?.text === c.unless)).toBe(true);
      expect(row.asNeeded).not.toBe(true);
    }
    expect(row.schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
    expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 }))
      .toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
  }
});
