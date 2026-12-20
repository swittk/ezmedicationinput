import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionActionMap: {
  irrigate: { ...getMedicationInstructionAction("rinse")!, code: "irrigate", display: "Irrigate", aliases: ["irrigate"], i18n: {} }
} };

it.each([
  ["Do not rub the eye or wash the hands.", "wash", "site", "the hands", "85562004", undefined],
  ["Do not rub the eye or rinse with water.", "rinse", "substance", "water", "11713004", undefined],
  ["Do not rub the eye or irrigate with saline.", "irrigate", "substance", "saline", undefined, custom],
  ["ห้ามขยี้ตาหรือล้างหน้าด้วยน้ำ", "wash", "substance", "น้ำ", "11713004", { locale: "th" }],
] as const)("retains the authored signed recipient at every public boundary: %s",
  (source, lemma, role, text, code, options) => {
    const parsed = parseSig(source, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(input));
      const roundTrip = importCanonicalCourse(wire);
      expect(roundTrip.instruction).toBe(source);
      const members = roundTrip.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.coverage?.complete).toBe(true);
      expect(graph.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
        ["rub", "negate"], [lemma, "negate"]
      ]);
      expect(graph.actions[1].args.map(argument => [argument.role, argument.text, argument.coding?.code]))
        .toContainEqual([role, text, code]);
      expect(graph.connectorSpans).toEqual([expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      })]);
      expect(nextDueDoses(wire, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2 })).toEqual([]);
    }
  });
