import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

it.each([
  { locale: "en", prefix: "Rinse 10 mL for 30 seconds twice daily after inhaling 1 puff",
    sequel: ", then do not eat for 5 minutes.", elapsed: 5, action: "rinse", signed: true, nested: 1 },
  { locale: "th", prefix: "กลั้วปาก 10 มล. นาน 30 วินาที วันละ 2 ครั้ง หลังสูด 2 พัฟ",
    sequel: " แล้วห้ามกินอาหารเป็นเวลา 30 นาที", elapsed: 30, action: "swish", signed: true, nested: 2 },
  { locale: "th", prefix: "กลั้วปาก 10 มล. นาน 30 วินาที วันละ 2 ครั้ง หลังสูด 2 พัฟ",
    sequel: " แล้วกินอาหารเป็นเวลา 30 นาที", elapsed: 30, action: "swish", signed: false, nested: 2 }
] as const)("keeps the authored Then on its measured procedure rather than the nested Amount: $prefix $sequel", row => {
  const parsed = parseSig(row.prefix + row.sequel, { locale: row.locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(form));
    const members = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [measured] = members;
    expect(measured.amounts?.map(a => ({ value: a.quantity?.value, unit: a.quantity?.unit }))).toEqual([{ value: 10, unit: "mL" }]);
    expect(measured.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const graph = measured.syntax?.instructionGraph!;
    expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual([row.action, "inhale", "eat-food"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "duration", quantity: { value: 30, unit: "s" } }));
    expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: row.nested, unit: "puff" } }));
    expect(graph.actions[2].polarity).toBe(row.signed ? "negate" : undefined);
    expect(graph.actions[2].args).toContainEqual(expect.objectContaining({ role: "duration", quantity: { value: row.elapsed, unit: "min" } }));
    expect(graph.relations?.map(link => [link.kind, link.fromActionIndex, link.toActionIndex]))
      .toEqual([["after", 0, 1], ["then", 0, 2]]);
    expect(nextDueDoses(fresh, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: fresh, ...query, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 20, unit: "mL" });
  }
});
