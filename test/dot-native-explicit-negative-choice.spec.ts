import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionActionMap: {
  wardwash: { ...getMedicationInstructionAction("wash")!, code: "wardwash", display: "Wardwash", aliases: ["wardwash"], i18n: {} }
} };
const thai: ParseOptions = { locale: "th" };
const due = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

it.each([
  ["Do not rub the eye or do not wash the hands.", undefined, ["rub", "wash"], [["rub", "wash", "or", true]]],
  ["Do not rub the eye and do not wash the hands.", undefined, ["rub", "wash"], [["rub", "wash", "and", true]]],
  ["Do not rinse with water or do not wash the hands.", undefined, ["rinse", "wash"], [["rinse", "wash", "or", true]]],
  ["Do not rub the eye or do not wash the hands or do not rinse with water.", undefined, ["rub", "wash", "rinse"],
    [["rub", "wash", "or", true], ["wash", "rinse", "or", true]]],
  ["Do not rub the eye or do not wash the hands or touch the applicator.", undefined, ["rub", "wash", "touch"],
    [["rub", "wash", "or", true], ["wash", "touch", "or", false]]],
  ["Do not crush or chew. Do not rub the eye or do not wash the hands.", undefined, ["crush", "chew", "rub", "wash"],
    [["crush", "chew", "or", false], ["rub", "wash", "or", true]]],
  ["Do not rub the eye or do not wash the hands. Do not crush or chew.", undefined, ["rub", "wash", "crush", "chew"],
    [["rub", "wash", "or", true], ["crush", "chew", "or", false]]],
  ["Do not rub the eye or do not wash the hands. Do not rinse with water.", undefined, ["rub", "wash", "rinse"],
    [["rub", "wash", "or", true]]],
  ["Do not crush or chew 1 tablet every morning. Do not rub the eye or do not wash the hands.", undefined, ["crush", "chew", "rub", "wash"],
    [["crush", "chew", "or", false], ["rub", "wash", "or", true]]],
  ["Do not rub the eye or do not wash the hands. Do not touch the applicator or do not rinse with water.", undefined, ["rub", "wash", "touch", "rinse"],
    [["rub", "wash", "or", true], ["touch", "rinse", "or", true]]],
  ["Do not rub the eye or do not wardwash the hands.", custom, ["rub", "wardwash"], [["rub", "wardwash", "or", true]]],
  ["ห้ามขยี้ตาหรือห้ามล้างมือ", thai, ["rub", "wash"], [["rub", "wash", "หรือ", true]]],
  ["ถ้าคัน ห้ามขยี้ตาหรือห้ามล้างมือ", thai, ["rub", "wash"], [["rub", "wash", "หรือ", true]]],
  ["Take 1 tablet at 20:00. Do not rub the eye or do not wash the hands.", undefined, ["rub", "wash"], [["rub", "wash", "or", true]]],
  ["Do not rub the eye or do not wash the hands. Take 1 tablet at 20:00.", undefined, ["rub", "wash"], [["rub", "wash", "or", true]]]
] as const)("keeps independent explicit prohibitions and their authored relations: %s",
  (source, options, expectedActions, expectedLinks) => {
    const parsed = parseSig(source, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const positive = source.includes("Take 1 tablet at 20:00");
    const reference = positive ? nextDueDoses(parseSig("Take 1 tablet at 20:00.").fhirNext, due) : [];
    const shared = new Set<string>(expectedLinks.filter(link => !link[3]).map(link => link[1]));
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(input));
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      const actions = graphs.flatMap(graph => graph.actions);
      expect(actions.map(action => [action.predicate.lemma, action.polarity, action.polaritySource]))
        .toEqual(expectedActions.map(lemma => [lemma, "negate", shared.has(lemma) ? "shared" : undefined]));
      expect(graphs.flatMap(graph => (graph.connectorSpans ?? []).filter(link => link.actionEndpoints).map(link => {
        const support = link.actionEndpoints!;
        expect(source.slice(link.start, link.end)).toBe(link.text);
        expect(link.coordination).toBe(link.text === "and" ? "conjunction" : "disjunction");
        return [graph.actions[support.leftActionIndex].predicate.lemma, graph.actions[support.rightActionIndex].predicate.lemma,
          link.text, support.explicitRight === true];
      }))).toEqual(expectedLinks);
      if (actions.some(action => action.predicate.lemma === "rinse")) {
        expect(actions.find(action => action.predicate.lemma === "rinse")?.args)
          .toContainEqual(expect.objectContaining({ role: "substance", text: "water" }));
      }
      if (source.includes("every morning")) {
        expect(actions.find(action => action.predicate.lemma === "chew")?.args).toEqual(
          expect.arrayContaining([expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } }),
            expect.objectContaining({ role: "time", normalized: "MORN" })]));
        expect(actions.slice(2).flatMap(action => action.args).some(arg => arg.role === "time")).toBe(false);
      }
      if (source.startsWith("ถ้าคัน"))
        expect(graphs[0].relations?.filter(link => link.kind === "if").map(link => link.toActionIndex)).toEqual([0, 1]);
      expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual(positive ? [1] : []);
      expect(nextDueDoses(wire, due)).toEqual(reference);
    }
  });
