import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("the selected procedural condition ends before the consequent", () => {
  it.each([
    ["if irritation occurs", " ", "stop use"],
    ["if irritation occurs", "    ", "stop use"],
    ["if irritation occurs,", " ", "stop use"],
    ["if irritation occurs then", " ", "stop use"],
    ["if nausea develops", " ", "stop use"],
    ["ถ้าเวียนศีรษะ", " ", "หยุดยา"]
  ])("keeps only the authored marker and predicate in %s%s%s", (condition, gap, action) => {
    const source = condition + gap + action;
    const p = parseSig(source);
    expect(p.input).toBe(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      const graph = member.syntax?.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      const [edge] = graph.relations!;
      expect(edge).toMatchObject({ kind: "if", text: condition, toActionIndex: 0,
        span: { start: 0, end: condition.length } });
      expect(source.slice(edge.span!.start, edge.span!.end)).toBe(condition);
      expect(graph.actions[0].span).toEqual({ start: condition.length + gap.length, end: source.length });
      expect(graph.coverage).toMatchObject({
        understoodCharacters: condition.length + action.length, opaqueCharacters: 0, complete: true, ratio: 1
      });
      expect(input).toEqual(view);
    }
  });

  it("keeps a sequenced prohibition under the rash condition through both FHIR versions", () => {
    const p = parseSig("If rash then do not drive.");
    for (const input of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { lemma: "drive" }, polarity: "negate" }]);
      expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0,
        condition: { text: "rash", coding: { code: "271807003" } } }]);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามขับรถ");
    }
  });

  it("keeps an unfinished conditional as authored without assigning a treatment site", () => {
    const source = "If rash then";
    const p = parseSig(source);
    for (const input of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.target).toBeUndefined();
      expect(member.syntax?.site).toBeUndefined();
      expect(member.syntax?.instructionGraph).toMatchObject({ actions: [], opaqueSpans: [{ text: source }] });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/^If rash then\.?$/u);
    }
  });
});

describe("a marker with several lexical readings still selects one real consequent", () => {
  it.each(["Observe for dizziness daily", "Check blood pressure for 3 days", "Take 1 tablet daily"])(
    "preserves %s before a separate conditional command, without requiring an unspoken comma", before => {
      const input = before + ". If dizzy contact your doctor. Take 2 tablets twice daily.";
      const p = parseSig(input);
      expect(p.meta.leftoverText).toBeFalsy();
      for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
        const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(s => s.administrations);
        expect(rows).toHaveLength(3);
        for (const row of rows) expect(row.asNeeded).toBeFalsy();
        const [prior, contact, next] = rows;
        if (before === "Take 1 tablet daily") {
          expect(prior.amounts?.[0].quantity?.value).toBe(1);
          expect(prior.schedule?.recurrence?.frequency).toBe(1);
        } else {
          const graph = prior.syntax?.instructionGraph;
          expect(graph?.actions.map(a => a.predicate.lemma)).toEqual([before === "Observe for dizziness daily" ? "observe" : "check"]);
          expect(graph?.relations?.length ?? 0).toBe(0);
          expect(prior.amounts).toBeUndefined();
        }
        expect(contact.syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma: "contact" } }],
          relations: [{ kind: "if", toActionIndex: 0, condition: { text: "dizzy" } }] });
        expect(next.amounts?.[0].quantity?.value).toBe(2);
        expect(next.schedule?.recurrence?.frequency).toBe(2);
        expect(next.predicate).toBeUndefined();
      }
    }
  );
});

it("preserves the registered compound nominal and both independent recipients", () => {
  const input = "Take 1 capsule. If light or shade call the clinic. If tired contact your doctor.";
  const p = parseSig(input, { symptomMap: {
    "light or shade": { text: "Contrast", coding: { system: "urn:provider:finding", code: "contrast" } }
  } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(3);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma: "call" } }],
      relations: [{ kind: "if", toActionIndex: 0, condition: { text: "light or shade",
        coding: { system: "urn:provider:finding", code: "contrast" } } }] });
    expect(rows[2].syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma: "contact" } }],
      relations: [{ kind: "if", toActionIndex: 0, condition: { text: "tired" } }] });
  }
});

describe("a registered fronted predicate on a procedure without a comma", () => {
  it.each([
    ["If dizzy monitor blood pressure", "404640003", undefined],
    ["ถ้าเวียนศีรษะ สังเกตอาการปวด", "404640003", undefined],
    ["If lights or shadows monitor blood pressure", "contrast", { symptomMap: {
      "lights or shadows": { text: "Contrast", coding: { system: "urn:provider:finding", code: "contrast" } }
    } }]
  ] as const)("places the selected condition on the observation in %s", (source, code, options) => {
    const p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[0].syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma: "observe" } }],
        relations: [{ kind: "if", toActionIndex: 0, condition: { coding: { code } } }] });
    }
  });

  it("keeps neighboring medication unguarded and preserves its dose", () => {
    const p = parseSig("If smoky monitor blood pressure. Take 2 tablets", {
      symptomMap: { smoky: { text: "Smoke", coding: { system: "urn:provider:finding", code: "smoke" } } }
    });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(2);
      expect(rows[0].syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma: "observe" } }],
        relations: [{ kind: "if", toActionIndex: 0, condition: { coding: { code: "smoke" } } }] });
      expect(rows[1].amounts?.[0].quantity?.value).toBe(2);
      expect(rows[1].predicate).toBeUndefined();
      expect(rows[1].asNeeded).toBeFalsy();
    }
  });
});
