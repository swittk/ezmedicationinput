import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const provider: ParseOptions = { instructionActionMap: { wardpage: {
  code: "wardpage", display: "Page on ward", semanticClass: "communicate", procedural: true,
  argumentParser: "object-duration", argumentParserConfig: { directObjectCategory: "recipient" },
  realizer: "object-duration"
} } };

it.each([
  ["Take 1 tablet call clinic after 2 hours", 1, false, "call", "clinic", 2, false],
  ["Take 2 tablets PRN wardpage your doctor in 3 hours", 2, true, "wardpage", "doctor", 3, false],
  ["Take 1 tablet PRN, call clinic after 2 hours", 1, true, "call", "clinic", 2, false],
  ["Take 1 tablet if needed notify the clinic after 5 hours", 1, false, "notify", "clinic", 5, true],
  ["Take 2 tablets, if fever persists wardpage your doctor in 1 hour", 2, false, "wardpage", "doctor", 1, true],
  ["กิน 2 เม็ด โทรหาคลินิกหลัง 3 ชั่วโมง", 2, false, "call", "clinic", 3, false]
] as const)("keeps the measured administration separate from the registered follow-up in %s",
  (source, quantity, prn, lemma, recipient, elapsed, guarded) => {
    const p = parseSig(source, provider);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      expect(course.stages).toHaveLength(1);
      const stage = course.stages[0];
      expect(stage.start?.displacement).toBeUndefined();
      expect(stage.administrations).toHaveLength(1);
      const dose = stage.administrations[0];
      expect(dose.amounts?.[0]?.quantity.value).toBe(quantity);
      expect(!!dose.asNeeded).toBe(prn);
      expect(dose.delayMinutes).toBeUndefined();
      const graph = dose.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { lemma }, args: [
        { role: "object", conceptId: recipient }, { role: "duration", quantity: { value: elapsed, unit: "h" } }
      ] }]);
      expect(graph?.relations?.some(link => link.kind === "if" && link.toActionIndex === 0) ?? false).toBe(guarded);
    }
  });

it("keeps independent follow-ups and their conditions with the indicated administrations", () => {
  const source = "Take 1 tablet PRN, call clinic after 1 hour. " +
    "Take 2 tablets if needed wardpage your doctor in 2 hours. " +
    "Take 3 tablets at 11:00. Take 4 tablets, if dizzy call the clinic in 4 hours.";
  const p = parseSig(source, provider);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => {
      const graph = row.syntax?.instructionGraph;
      return [row.amounts?.[0]?.quantity.value, !!row.asNeeded, row.schedule?.recurrence?.clocks,
        graph?.actions.map(action => action.predicate.lemma), graph?.actions[0]?.args[1]?.quantity?.value,
        graph?.relations?.some(link => link.kind === "if" && link.toActionIndex === 0) ?? false];
    })).toEqual([
      [1, true, undefined, ["call"], 1, false],
      [2, false, undefined, ["wardpage"], 2, true],
      [3, false, ["11:00:00"], undefined, undefined, false],
      [4, false, undefined, ["call"], 4, true]
    ]);
  }
});
