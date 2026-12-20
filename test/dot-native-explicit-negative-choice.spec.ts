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

it.each([
  ["ห้ามขยี้ตาหรือการล้างมือ. ถ้าคัน ห้ามล้างหน้าหรือการล้างด้วยน้ำ", thai,
    ["rub", "wash", "wash", "rinse"], [[0, 1], [2, 3]], [[2, "if", "Itching"], [3, "if", "Itching"]], false],
  ["ห้ามขยี้ตาหรือการกิน 1 เม็ด. ถ้าคัน ห้ามล้างหน้าหรือการล้างด้วยน้ำ", thai,
    ["rub", "take", "wash", "rinse"], [[0, 1], [2, 3]], [[2, "if", "Itching"], [3, "if", "Itching"]], false],
  ["ห้ามขยี้ตาหรือการล้างมือ. ห้ามล้างหน้าหรือการล้างด้วยน้ำถ้าคัน", thai,
    ["rub", "wash", "wash", "rinse"], [[0, 1], [2, 3]], [[2, "if", "Itching"], [3, "if", "Itching"]], false],
  ["ถ้าคัน ห้ามล้างหน้าหรือการล้างด้วยน้ำ. ห้ามขยี้ตาหรือการล้างมือ", thai,
    ["wash", "rinse", "rub", "wash"], [[0, 1], [2, 3]], [[0, "if", "Itching"], [1, "if", "Itching"]], false],
  ["ห้ามขยี้ตาหรือการล้างมือ. ถ้าคัน ห้ามล้างหน้า", thai,
    ["rub", "wash", "wash"], [[0, 1]], [[2, "if", "Itching"]], false],
  ["Do not rub the eyes or wash the hands. If itchy, do not wash the face or rinse with water.", undefined,
    ["rub", "wash", "wash", "rinse"], [[0, 1], [2, 3]], [[2, "if", "Itching"], [3, "if", "Itching"]], false],
  ["Do not rub the eyes or wash the hands. Do not wash the face or rinse with water if itchy.", undefined,
    ["rub", "wash", "wash", "rinse"], [[0, 1], [2, 3]], [[2, "if", "Itching"], [3, "if", "Itching"]], false],
  ["Do not rub the eyes or wash the hands. Unless itchy, do not wash the face or rinse with water.", undefined,
    ["rub", "wash", "wash", "rinse"], [[0, 1], [2, 3]], [[2, "unless", "Itching"], [3, "unless", "Itching"]], false],
  ["Do not rub the eyes or wash the hands. If itchy, do not wardwash the face or rinse with water.", custom,
    ["rub", "wash", "wardwash", "rinse"], [[0, 1], [2, 3]], [[2, "if", "Itching"], [3, "if", "Itching"]], false],
  ["Do not rub the eyes or wash the hands. If pressure is below 90 mmHg, do not wash the face or rinse with water.", undefined,
    ["rub", "wash", "wash", "rinse"], [[0, 1], [2, 3]], [[2, "if", "pressure < 90 mmHg"], [3, "if", "pressure < 90 mmHg"]], false],
  ["If rash, do not wash the face or rinse with water. If dizzy, do not rub the eyes or wash the hands.", undefined,
    ["wash", "rinse", "rub", "wash"], [[0, 1], [2, 3]], [[0, "if", "Rash"], [1, "if", "Rash"], [2, "if", "Dizziness"], [3, "if", "Dizziness"]], false],
  ["Take 1 tablet at 08:00. If itchy, do not rub the eyes or wash the hands.", undefined,
    ["rub", "wash"], [[0, 1]], [[0, "if", "Itching"], [1, "if", "Itching"]], true]
] as const)("the condition selects its own exact signed recipients across hard sentences: %s",
  (source, options, words, expectedEdges, expectedConditions, independentDose) => {
    const parsed = parseSig(source, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const control = independentDose ? nextDueDoses(parseSig("Take 1 tablet at 08:00.").fhirNext, due) : [];
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(input));
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      expect(graphs.flatMap(graph => graph.actions).map(action => [action.predicate.lemma, action.polarity]))
        .toEqual(words.map(word => [word, "negate"]));
      const edges: [number, number][] = [];
      const conditions: [number, string, string | undefined][] = [];
      let offset = 0;
      for (const graph of graphs) {
        for (const link of graph.connectorSpans ?? []) {
          if (!link.actionEndpoints) continue;
          expect(link.coordination).toBe("disjunction");
          expect(source.slice(link.start, link.end)).toBe(link.text);
          edges.push([offset + link.actionEndpoints.leftActionIndex, offset + link.actionEndpoints.rightActionIndex]);
        }
        for (const relation of graph.relations ?? []) {
          if (relation.kind !== "if" && relation.kind !== "unless") continue;
          conditions.push([offset + relation.toActionIndex, relation.kind,
            relation.condition && "normalized" in relation.condition ? relation.condition.normalized : undefined]);
        }
        offset += graph.actions.length;
      }
      expect(edges).toEqual(expectedEdges);
      expect(conditions).toEqual(expectedConditions);
      expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual(independentDose ? [1] : []);
      expect(nextDueDoses(wire, due)).toEqual(control);
    }
  });

it.each([
  ["Do not rub the eye or do not wash the face if itchy.", [1]],
  ["Do not rub the eye or wash the face if itchy.", [0, 1]],
  ["If itchy, do not rub the eye or do not wash the face.", [0, 1]]
] as const)("binds the condition to its independently signed group in %s", (source, targets) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rub", "wash"]);
    expect(graph?.relations?.filter(edge => edge.kind === "if").map(edge => edge.toActionIndex)).toEqual(targets);
  }
});
