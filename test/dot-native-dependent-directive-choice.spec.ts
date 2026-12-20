import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const thai = { locale: "th" };
const due = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

it.each([
  ["หลีกเลี่ยงการขยี้ตาหรือการล้างหน้า", ["rub", "wash"], ["หรือ"]],
  ["ห้ามขยี้ตาหรือการล้างหน้า", ["rub", "wash"], ["หรือ"]],
  ["หลีกเลี่ยงการขยี้ตาและการล้างหน้า", ["rub", "wash"], ["และ"]],
  ["ห้ามขยี้ตาหรือการล้างหน้าหรือจับปลายหลอด", ["rub", "wash", "touch"], ["หรือ", "หรือ"]],
  ["หลีกเลี่ยงการขยี้ตาและการล้างหน้าและการจับปลายหลอด", ["rub", "wash", "touch"], ["และ", "และ"]],
  ["ถ้าคัน ห้ามขยี้ตาหรือการล้างหน้า", ["rub", "wash"], ["หรือ"]],
  ["ห้ามขยี้ตาหรือการล้างหน้า. กิน 1 เม็ด เวลา 20:00", ["rub", "wash"], ["หรือ"]],
  ["กิน 1 เม็ด เวลา 20:00. ห้ามขยี้ตาหรือการล้างหน้า", ["rub", "wash"], ["หรือ"]],
  ["ห้ามขยี้ตาและการล้างหน้าและให้ล้างมือ", ["rub", "wash", "wash"], ["และ", "และ"]]
] as const)("binds the actual dependent Action to its original coordinator: %s", (source, words, connectors) => {
  const parsed = parseSig(source, thai);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const measured = source.includes("เวลา 20:00");
  const expectedDue = measured ? nextDueDoses(parseSig("กิน 1 เม็ด เวลา 20:00", thai).fhirNext, due) : [];
  const rightIsExplicit = source.endsWith("ให้ล้างมือ");
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(input));
    const course = importCanonicalCourse(wire);
    expect(course.instruction).toBe(source);
    const rows = course.stages.flatMap(stage => stage.administrations);
    const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
    const actions = graphs.flatMap(graph => graph.actions);
    expect(actions.map(action => [action.predicate.lemma, action.polarity, action.polaritySource]))
      .toEqual(words.map((lemma, i) => rightIsExplicit && i === words.length - 1
        ? [lemma, undefined, undefined] : [lemma, "negate", i ? "shared" : undefined]));
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "site", text: "ตา" }));
    expect(actions[1].args).toContainEqual(expect.objectContaining({ text: "หน้า" }));
    expect(graphs.flatMap(graph => (graph.connectorSpans ?? []).filter(link => link.actionEndpoints).map(link => {
      expect(source.slice(link.start, link.end)).toBe(link.text);
      return [link.text, link.coordination, link.actionEndpoints!.leftActionIndex, link.actionEndpoints!.rightActionIndex,
        link.actionEndpoints!.explicitRight === true];
    }))).toEqual(connectors.map((link, i) =>
      [link, link === "และ" ? "conjunction" : "disjunction", i, i + 1, rightIsExplicit && i === connectors.length - 1]));
    if (source.startsWith("ถ้าคัน")) expect(graphs[0].relations?.filter(link => link.kind === "if").map(link => link.toActionIndex))
      .toEqual([0, 1]);
    expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual(measured ? [1] : []);
    expect(nextDueDoses(wire, due)).toEqual(expectedDue);
  }
});

it.each(["การล้างหน้า", "กิน 1 เม็ดทุกวันและการล้างหน้า"])(
  "does not manufacture a negative directive for an ungoverned nominalization: %s", source => {
    const parsed = parseSig(source, thai);
    expect(parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
      .some(action => action.polarity === "negate")).toBe(false);
  });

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
