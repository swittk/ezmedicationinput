import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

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
        const measured = before === "Take 1 tablet daily";
        expect(rows).toHaveLength(measured ? 2 : 3);
        for (const row of rows) expect(row.asNeeded).toBeFalsy();
        const prior = rows[0], contact = measured ? prior : rows[1], next = rows[rows.length - 1];
        if (measured) {
          const day = "2026-10-21T00:00:00Z";
          expect(calculateTotalUnits({ dosage: wire, orderedAt: day, from: day, timeZone: "UTC",
            durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: 5, unit: "tab" });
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

describe("a directive-only lexical entry can follow an actual grammatical boundary", () => {
  const provider = {
    symptomMap: { smoky: { text: "Smoke", coding: { system: "urn:provider:finding", code: "smoke" } } },
    instructionActionMap: { survey: { code: "survey", semanticClass: "observe", display: "Survey",
      procedural: true, argumentParser: "object-duration" as const, realizer: "object-duration" as const,
      directiveOnlyAliases: ["survey"] } }
  };
  it.each([
    ["If dizzy check blood pressure", "check", "404640003"],
    ["If dizzy watch blood pressure", "observe", "404640003"],
    ["ถ้าเวียนศีรษะ ตรวจความดันโลหิต", "check", "404640003"],
    ["If smoky survey temperature", "survey", "smoke"]
  ])("accepts the registered imperative in %s", (text, lemma, code) => {
    const p = parseSig(text, provider);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = [];
      for (const stage of importCanonicalCourse(structuredClone(wire)).stages) rows.push(...stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[0].syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma } }],
        relations: [{ kind: "if", toActionIndex: 0, condition: { coding: { code } } }] });
    }
  });
  it.each([["Wear a watch daily", "wear"], ["Consult a doctor for a check", "consult"],
    ["If the watch stops call the clinic", "call"]])("does not turn the noun in %s into an imperative", (text, verb) => {
    const p = parseSig(text);
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = [];
      for (const stage of importCanonicalCourse(structuredClone(wire)).stages) rows.push(...stage.administrations);
      const actions = [];
      for (const row of rows) for (const action of row.syntax?.instructionGraph?.actions ?? []) actions.push(action.predicate.lemma);
      expect(actions).toEqual([verb]);
    }
  });
});

it("keeps a separately guarded action at each period, even if it can also serve as an adjunct", () => {
  const source = "If dizzy check blood pressure. If smoky watch temperature. If dizzy survey the pulse. Take 2 tablets.";
  const p = parseSig(source, {
    symptomMap: { smoky: { text: "Smoke", coding: { system: "urn:provider:finding", code: "smoke" } } },
    instructionActionMap: { survey: { code: "survey", semanticClass: "observe", display: "Survey", procedural: true,
      argumentParser: "object-duration", realizer: "object-duration", directiveOnlyAliases: ["survey"] } }
  });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = [];
    for (const stage of importCanonicalCourse(structuredClone(wire)).stages) rows.push(...stage.administrations);
    expect(rows).toHaveLength(4);
    for (const [i, [lemma, code]] of [["check", "404640003"], ["observe", "smoke"], ["survey", "404640003"]].entries())
      expect(rows[i].syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma } }],
        relations: [{ kind: "if", toActionIndex: 0, condition: { coding: { code } } }] });
    expect(rows[3].amounts?.[0].quantity?.value).toBe(2);
    expect(rows[3].predicate).toBeUndefined();
    expect(rows[3].asNeeded).toBeFalsy();
  }
});

it("does not treat a guarded observation as exclusively attached to a neighboring observation", () => {
  const p = parseSig("If dizzy monitor blood pressure. If dizzy, check the pulse. If dizzy monitor temperature.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = [];
    for (const stage of importCanonicalCourse(structuredClone(wire)).stages) rows.push(...stage.administrations);
    expect(rows).toHaveLength(3);
    for (const [i, lemma] of ["observe", "check", "observe"].entries())
      expect(rows[i].syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma } }],
        relations: [{ kind: "if", toActionIndex: 0, condition: { coding: { code: "404640003" } } }] });
  }
});
