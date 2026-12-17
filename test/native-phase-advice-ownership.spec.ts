import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  { warning: "ห้ามเขย่าขวด", lemma: "shake" },
  { warning: "ห้ามเขย่าขวด.", lemma: "shake" },
  { warning: "do not blot the dropper", lemma: "clinic-blot" },
  { warning: "do not blot the dropper.", lemma: "clinic-blot" },
])("retains a phase's own safety instruction through parallel continuation: $warning", ({ warning, lemma }) => {
  const parsed = parseSig("1 drop OS QID x7d then BID; 1 drop OD QID x1mo then daily, " + warning, {
    instructionActionMap: { blot: { code: "clinic-blot", semanticClass: "procedure", display: "Blot", procedural: true } }
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    expect(stages.map(s => s.start?.displacement && [s.start.displacement.value, s.start.displacement.unit]))
      .toEqual([undefined, [7, "d"], [1, "mo"]]);
    expect(stages.map(s => s.administrations.map(d => [
      d.target?.text ?? d.site?.text, d.amounts?.[0].quantity?.value, d.schedule?.recurrence?.frequency
    ]))).toEqual([
      [["left eye", 1, 4], ["right eye", 1, 4]],
      [["left eye", 1, 2], ["right eye", 1, 4]],
      [["left eye", 1, 2], ["right eye", 1, 1]]
    ]);
    for (const { administrations } of stages) {
      expect(administrations[0].syntax?.instructionGraph?.actions).toBeUndefined();
      expect(administrations[1].syntax?.instructionGraph?.actions).toMatchObject([{ polarity: "negate", predicate: { lemma } }]);
    }
  }
});

it("retains independently authored treatment phases across sentence boundaries", () => {
  const parsed = parseSig("1 drop OS QID x7d then BID; 1 drop OD QID x1mo then daily, do not touch dropper tip. " +
    "2 drops OS QID x7d then BID; 2 drops OD QID x1mo then daily, do not shake bottle.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    expect(stages.map(s => s.start?.displacement && [s.start.displacement.value, s.start.displacement.unit]))
      .toEqual([undefined, [7, "d"], [1, "mo"]]);
    for (let i = 0; i < stages.length; i++) {
      const administrations = stages[i].administrations;
      expect(administrations.map(d => [
        d.target?.text ?? d.site?.text, d.amounts?.[0].quantity?.value, d.schedule?.recurrence?.frequency,
        d.syntax?.instructionGraph?.actions?.[0]?.predicate.lemma
      ])).toEqual([
        ["left eye", 1, i ? 2 : 4, undefined],
        ["right eye", 1, i === 2 ? 1 : 4, "touch"],
        ["left eye", 2, i ? 2 : 4, undefined],
        ["right eye", 2, i === 2 ? 1 : 4, "shake"]
      ]);
    }
  }
});
