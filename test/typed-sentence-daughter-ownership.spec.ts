import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, type ParseOptions } from "../src";

const when = "2027-01-04T00:00:00Z";
const query = { orderedAt: when, from: when, timeZone: "UTC", limit: 16 };
const custom: ParseOptions = {
  instructionActionMap: {
    rill: { code: "rill", semanticClass: "cleanse", display: "Rill", procedural: true,
      argumentParser: "amount-duration", realizer: "amount-duration", acceptsAmount: true, definesDose: true }
  }
};

it.each([
  ["Rinse mouth", "rinse_mouth", undefined],
  ["Rill", "rill", custom]
] as const)("keeps the two authored %s programs independent across native and wire views", (head, lemma, options) => {
  const parsed = parseSig(
    head + " with 10 mL of water for 30 seconds then spit. " +
    head + " with 15 mL of water for 45 seconds then spit.", options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const course = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(course);
  for (const value of [course, wire.fhir, wire.fhirNext]) {
    const fresh = JSON.parse(JSON.stringify(value));
    const members = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    for (let index = 0; index < members.length; index++) {
      const m = members[index], graph = m.syntax?.instructionGraph;
      const amount = index ? 15 : 10, duration = index ? 45 : 30;
      expect(graph?.actions.map(a => a.predicate.lemma)).toEqual([lemma, "spit"]);
      expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: { value: amount, unit: "mL" } }),
        expect.objectContaining({ role: "duration", quantity: { value: duration, unit: "s" } })
      ]));
      expect(graph?.relations).toEqual([expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 })]);
      expect(m.text).toContain(amount + " mL");
      expect(m.text).not.toContain((index ? 10 : 15) + " mL");
    }
    expect(nextDueDoses(fresh, query)).toEqual([]);
  }
});

it("renders equal authored programs once in each source member, not as duplicated labels", () => {
  const sentence = "Rinse mouth with 10 mL of water for 30 seconds then spit.";
  const parsed = parseSig(sentence + " " + sentence);
  expect(parsed.items).toHaveLength(2);
  for (const item of parsed.items) {
    expect(item.longText.match(/10 mL/gu)).toHaveLength(1);
    expect(item.longText.match(/spit/gu)).toHaveLength(1);
  }
});

it("keeps registered time nominals inside their authored measured instructions", () => {
  const parsed = parseSig(
    "Take 1 tablet in the morning then 2 tablets at night. " +
    "Take 3 tablets in the morning then 4 tablets at night."
  );
  const native = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(native);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const value of [native, wire.fhir, wire.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3, 4]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["NIGHT"], ["MORN"], ["NIGHT"]]);
  }
});
