import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const thai = { locale: "th" };
const due = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

const hand = { role: "site", text: "มือ", conceptId: "hand", coding: expect.objectContaining({ code: "85562004" }) };
const water = { role: "substance", text: "น้ำ", conceptId: "water", coding: expect.objectContaining({ code: "11713004" }) };
const oneTablet = { role: "amount", text: "1 เม็ด", quantity: { value: 1, unit: "tab" } };

it.each([
  ["ห้ามขยี้ตาหรือการล้างมือ", ["rub", "wash"], [[0, 1, "หรือ"]], [hand], false],
  ["ห้ามขยี้ตาและการล้างมือ", ["rub", "wash"], [[0, 1, "และ"]], [hand], false],
  ["ห้ามล้างหน้าหรือการล้างมือและการล้างด้วยน้ำ", ["wash", "wash", "rinse"], [[0, 1, "หรือ"], [1, 2, "และ"]], [hand, water], false],
  ["ห้ามขยี้ตาหรือการล้างมือ. ห้ามล้างหน้าหรือการล้างด้วยน้ำ",
    ["rub", "wash", "wash", "rinse"], [[0, 1, "หรือ"], [2, 3, "หรือ"]], [hand, water], false],
  ["ห้ามขยี้ตาหรือการกิน 1 เม็ด", ["rub", "take"], [[0, 1, "หรือ"]], [oneTablet], false],
  ["ห้ามขยี้ตาและการกิน 1 เม็ด", ["rub", "take"], [[0, 1, "และ"]], [oneTablet], false],
  ["ห้ามขยี้ตาหรือการกลืน 1 เม็ด", ["rub", "swallow"], [[0, 1, "หรือ"]], [oneTablet], false],
  ["ห้ามขยี้ตาและการกลืน 1 เม็ด", ["rub", "swallow"], [[0, 1, "และ"]], [oneTablet], false],
  ["ถ้าคัน ห้ามขยี้ตาหรือการกิน 1 เม็ด", ["rub", "take"], [[0, 1, "หรือ"]], [oneTablet], false],
  ["ห้ามขยี้ตาหรือการกิน 1 เม็ด. กิน 2 เม็ดทุกวัน", ["rub", "take"], [[0, 1, "หรือ"]], [oneTablet], true],
  ["กิน 2 เม็ดทุกวัน. ห้ามขยี้ตาหรือการกลืน 1 เม็ด", ["rub", "swallow"], [[0, 1, "หรือ"]], [oneTablet], true]
] as const)("preserves selected dependent arguments without an independent administration: %s",
  (source, words, expectedEdges, expectedArgs, independentDose) => {
    const parsed = parseSig(source, thai);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const expectedDue = independentDose ? nextDueDoses(parseSig("กิน 2 เม็ดทุกวัน", thai).fhirNext, due) : [];
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(input));
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      const actions = graphs.flatMap(graph => graph.actions);
      expect(actions.map(action => action.predicate.lemma)).toEqual(words);
      const actualEdges: [number, number, string][] = [];
      const dependent = new Set<number>();
      let offset = 0;
      for (const graph of graphs) {
        for (const edge of graph.connectorSpans ?? []) {
          if (!edge.actionEndpoints) continue;
          expect(source.slice(edge.start, edge.end)).toBe(edge.text);
          expect(edge.coordination).toBe(edge.text === "และ" ? "conjunction" : "disjunction");
          expect(edge.actionEndpoints.explicitRight).not.toBe(true);
          const right = offset + edge.actionEndpoints.rightActionIndex;
          actualEdges.push([offset + edge.actionEndpoints.leftActionIndex, right, edge.text]);
          dependent.add(right);
        }
        offset += graph.actions.length;
      }
      expect(actualEdges).toEqual(expectedEdges);
      expect(actions.map((action, i) => [action.polarity, action.polaritySource]))
        .toEqual(words.map((_, i) => ["negate", dependent.has(i) ? "shared" : undefined]));
      expect([...dependent].map(i => actions[i].args)).toEqual(expectedArgs.map(arg => [
        expect.objectContaining(arg)
      ]));
      if (source.startsWith("ถ้าคัน")) {
        expect(graphs[0].relations?.filter(relation => relation.kind === "if").map(relation => relation.toActionIndex))
          .toEqual([0, 1]);
      }
      expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual(independentDose ? [2] : []);
      expect(nextDueDoses(wire, due)).toEqual(expectedDue);
    }
  });

it("does not invent a negative governor or schedule for an isolated anatomical nominal", () => {
  const parsed = parseSig("การล้างมือ", thai);
  const rows = importCanonicalCourse(parsed.fhirNext).stages.flatMap(stage => stage.administrations);
  expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
    .some(action => action.polarity === "negate")).toBe(false);
  expect(nextDueDoses(parsed.fhirNext, due)).toEqual([]);
});
