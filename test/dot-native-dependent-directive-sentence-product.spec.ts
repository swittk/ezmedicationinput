import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const thai = { locale: "th" };
const due = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

it.each([
  ["หลีกเลี่ยงการขยี้ตาหรือการล้างหน้า. ห้ามล้างมือหรือการจับปลายหลอด",
    ["rub", "wash", "wash", "touch"], [[0, 1], [2, 3]], "หรือ"],
  ["ห้ามขยี้ตาและการล้างหน้า. ห้ามล้างมือและการจับปลายหลอด",
    ["rub", "wash", "wash", "touch"], [[0, 1], [2, 3]], "และ"],
  ["ห้ามขยี้ตาหรือการล้างหน้า. ห้ามจับปลายหลอด", ["rub", "wash", "touch"], [[0, 1]], "หรือ"],
  ["ห้ามขยี้ตาหรือการล้างหน้าหรือการจับปลายหลอด. กิน 1 เม็ด เวลา 20:00",
    ["rub", "wash", "touch"], [[0, 1], [1, 2]], "หรือ"],
  ["ห้ามขยี้ตาและการล้างหน้าและการจับปลายหลอด. กิน 1 เม็ด เวลา 20:00",
    ["rub", "wash", "touch"], [[0, 1], [1, 2]], "และ"]
] as const)("retains the real nominalized Action and its own scope across sentences: %s",
  (source, words, expectedEdges, connective) => {
    const parsed = parseSig(source, thai);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const measured = source.includes("เวลา 20:00");
    const expectedDue = measured ? nextDueDoses(parseSig("กิน 1 เม็ด เวลา 20:00", thai).fhirNext, due) : [];
    const inherited = new Set<number>(expectedEdges.map(edge => edge[1]));
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(input));
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => [action.predicate.lemma, action.polarity, action.polaritySource]))
        .toEqual(words.map((word, i) => [word, "negate", inherited.has(i) ? "shared" : undefined]));
      let offset = 0;
      const actualEdges: [number, number][] = [];
      for (const row of rows) {
        const graph = row.syntax?.instructionGraph;
        if (!graph) continue;
        for (const edge of graph.connectorSpans ?? []) {
          if (!edge.actionEndpoints) continue;
          expect(source.slice(edge.start, edge.end)).toBe(connective);
          expect(edge.coordination).toBe(connective === "และ" ? "conjunction" : "disjunction");
          actualEdges.push([offset + edge.actionEndpoints.leftActionIndex, offset + edge.actionEndpoints.rightActionIndex]);
        }
        offset += graph.actions.length;
      }
      expect(actualEdges).toEqual(expectedEdges);
      expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual(measured ? [1] : []);
      expect(nextDueDoses(wire, due)).toEqual(expectedDue);
    }
  });

it("leaves unsupported separate nominalized wording uncoded with no signed owner", () => {
  const parsed = parseSig("กิน 1 เม็ดทุกวัน. การล้างหน้า", thai);
  expect(parsed.meta.leftoverText).toContain("การ");
  expect(parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
    .some(action => action.polarity === "negate")).toBe(false);
});
