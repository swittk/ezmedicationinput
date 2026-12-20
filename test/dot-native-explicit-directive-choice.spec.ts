import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionActionMap: {
  wardwash: { ...getMedicationInstructionAction("wash")!, code: "wardwash", display: "Wardwash", aliases: ["wardwash"], i18n: {} }
} };

it.each([
  ["Do not rub the eye or do wash the hands.", undefined, "wash", "disjunction", false, false],
  ["Do not rub the eye and do wash the hands.", undefined, "wash", "conjunction", false, false],
  ["ห้ามขยี้ตาหรือให้ล้างมือ", { locale: "th" }, "wash", "disjunction", false, false],
  ["ถ้าคัน ห้ามขยี้ตาและให้ล้างมือ", { locale: "th" }, "wash", "conjunction", true, false],
  ["Do not rub the eye or do wardwash the hands.", custom, "wardwash", "disjunction", false, false],
  ["Do not rub the eye or do wash the hands. Take 1 tablet daily.", undefined, "wash", "disjunction", false, true],
] as const)("preserves the explicit positive head without changing the signed one: %s",
  (source, options, lemma, coordination, guarded, measured) => {
    const parsed = parseSig(source, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    const expectedDoses = measured ? nextDueDoses(parseSig("Take 1 tablet daily.").fhirNext, query) : [];
    if (measured) expect(expectedDoses).toHaveLength(2);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(input));
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const original = members[0], graph = original.syntax!.instructionGraph!;
      expect(graph.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
        ["rub", "negate"], [lemma, undefined]
      ]);
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({ coordination,
        actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1, explicitRight: true }
      }));
      expect((graph.relations ?? []).filter(link => link.kind === "if").map(link => link.toActionIndex).sort())
        .toEqual(guarded ? [0, 1] : []);
      expect(nextDueDoses(wire, query)).toEqual(expectedDoses);
      expect(original.amounts?.[0].quantity?.value).toBe(measured ? 1 : undefined);
    }
  });
