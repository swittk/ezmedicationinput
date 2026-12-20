import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps each registered condition attached to its own selected procedure", () => {
  const result = parseSig("If flagstone, clean skin If sapphire, wash hands", { symptomMap: {
    first: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "stone" } },
    second: { text: "gem", aliases: ["sapphire"], coding: { system: "urn:test:scope", code: "gem" } }
  } });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "wash"]);
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.coding?.code]))
      .toEqual([["if", 0, "stone"], ["if", 1, "gem"]]);
    expect(graph?.connectorSpans ?? []).toHaveLength(0);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[0].asNeeded).toBeFalsy();
  }
});

it("does not turn independently guarded actions into one shared guard or OR", () => {
  const source = "If irritated, clean skin If dizzy, clean skin If redness develops, wash hands";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const graph = importCanonicalCourse(structuredClone(wire)).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.text]))
      .toEqual([["if", 0, "irritated"], ["if", 1, "dizzy"], ["if", 2, "redness develops"]]);
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "clean", "wash"]);
  }
});

it("retains a genuinely shared guard over an explicit ordered procedure", () => {
  const result = parseSig("If dizzy, clean skin then wash hands");
  expect(result.meta.leftoverText).toBeUndefined();
  const graph = result.meta.canonical.course!.stages[0].administrations[0].syntax?.instructionGraph;
  expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex])).toEqual([["if", 0], ["if", 1], ["then", 1]]);
});

it("keeps authored AND and OR on their own guarded Actions across all wire views", () => {
  const result = parseSig("If irritated, clean skin or if redness develops, wash hands and if dizzy, clean skin");
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "wash", "clean"]);
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.text]))
      .toEqual([["if", 0, "irritated"], ["if", 1, "redness develops"], ["if", 2, "dizzy"]]);
    expect(graph?.connectorSpans?.map(span => [span.coordination, span.actionEndpoints?.leftActionIndex,
      span.actionEndpoints?.rightActionIndex])).toEqual([["disjunction", 0, 1], ["conjunction", 1, 2]]);
    expect(rows[0].amounts).toBeUndefined();
  }
});

it("retains each follow-up recipient and its own provider condition", () => {
  const result = parseSig("If flagstone, call the clinic or if sapphire, call your doctor", { symptomMap: {
    first: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "stone" } },
    second: { text: "gem", aliases: ["sapphire"], coding: { system: "urn:test:scope", code: "gem" } }
  } });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const row = importCanonicalCourse(structuredClone(wire)).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.args[0]?.text]))
      .toEqual([["call", "the clinic"], ["call", "your doctor"]]);
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.coding?.code]))
      .toEqual([["if", 0, "stone"], ["if", 1, "gem"]]);
    expect(graph?.connectorSpans?.[0]).toMatchObject({ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } });
    expect(row.amounts).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
  }
});

it("does not let a following call steal a medication's postposed indication", () => {
  const parsed = parseSig("Take 1 tablet if dizzy, call your doctor.");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toContainEqual(expect.objectContaining({ amounts: [expect.objectContaining({
      quantity: expect.objectContaining({ value: 1, unit: "tab" }) })], asNeeded: true }));
  }
});

it("keeps each scoped procedure, body site and typed finding with an unpunctuated disjunction", () => {
  const source = "If flagstone rinse the eye or if sapphire wash hands";
  const result = parseSig(source, { symptomMap: {
    first: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "stone" } },
    second: { text: "gem", aliases: ["sapphire"], coding: { system: "urn:test:scope", code: "gem" } }
  } });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const row = importCanonicalCourse(structuredClone(wire)).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, source.slice(action.span.start, action.span.end)]))
      .toEqual([["rinse", "rinse the eye"], ["wash", "wash hands"]]);
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.coding?.code]))
      .toEqual([["if", 0, "stone"], ["if", 1, "gem"]]);
    expect(graph?.connectorSpans).toMatchObject([{ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
    expect(row.amounts).toBeUndefined();
  }
});

it.each([
  ["If needed, wash eyes. Take 1 tablet by mouth daily", "en"],
  ["ถ้าจำเป็น ล้างตา. กิน 1 เม็ด ทุกวัน", "th"]
] as const)("keeps the Site's own Route inside its Action, apart from the next dose: %s", (source, locale) => {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions[0].args[0]?.coding?.code).toBe("81745001");
    expect(graph?.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 0 });
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[1].route?.coding?.[0]?.code).toBe("26643006");
  }
});

it.each([
  ["ถ้าระคายเคือง ล้างหน้า ถ้าผิวแดง ล้างมือ ถ้าจำเป็น ล้างตา. กิน 1 เม็ด ทุกวัน", "th", ["ล้างหน้า", "ล้างมือ", "ล้างตา"], 1],
  ["If flagstone clean skin if sapphire wash hands. Take 2 tablets daily", "en", ["clean skin", "wash hands"], 2]
] as const)("leaves every guard on its own unmeasured Action before a measured sentence: %s", (source, locale, sites, amount) => {
  const p = parseSig(source, { locale, symptomMap: {
    first: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "stone" } },
    second: { text: "gem", aliases: ["sapphire"], coding: { system: "urn:test:scope", code: "gem" } }
  } });
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => source.slice(action.span.start, action.span.end))).toEqual(sites);
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex])).toEqual(sites.map((_, i) => ["if", i]));
    if (locale === "en") expect(graph?.relations?.map(e => e.condition?.coding?.code)).toEqual(["stone", "gem"]);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
    expect(rows[1].route?.coding?.[0]?.code).toBe("26643006");
    expect(rows[1].schedule?.recurrence?.frequency).toBe(1);
    expect(rows[1].asNeeded).toBeFalsy();
  }
});

it("keeps both sets of guarded actions on opposite sides of a measured sentence", () => {
  const source = "If flagstone clean skin if sapphire wash hands. Take 2 tablets daily. If flagstone wash hands or if sapphire clean skin";
  const p = parseSig(source, { symptomMap: {
    first: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "stone" } },
    second: { text: "gem", aliases: ["sapphire"], coding: { system: "urn:test:scope", code: "gem" } }
  } });
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(3);
    for (const i of [0, 2]) {
      const graph = rows[i].syntax?.instructionGraph;
      expect(graph?.actions.map(a => source.slice(a.span.start, a.span.end)))
        .toEqual(i === 0 ? ["clean skin", "wash hands"] : ["wash hands", "clean skin"]);
      expect(graph?.relations?.map(r => [r.toActionIndex, r.condition?.coding?.code])).toEqual([[0, "stone"], [1, "gem"]]);
      expect(rows[i].amounts).toBeUndefined();
    }
    expect(rows[2].syntax?.instructionGraph?.connectorSpans?.[0]).toMatchObject({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    });
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(rows[1].asNeeded).toBeFalsy();
  }
});

it.each([
  ["If irritated clean skin if redness develops wash hands if needed rinse the eye", "257553007", "redness develops"],
  ["If flagstone clean skin if sapphire wash hands if needed rinse the eye", "stone", "gem"],
  ["If irritated, clean skin if redness develops, wash hands if needed, rinse the eye", "257553007", "redness develops"],
  ["If flagstone, clean skin if sapphire, wash hands if needed, rinse the eye", "stone", "gem"]
])("keeps a phrasal Site inside the guarded procedure instead of consuming the following dose: %s", (clauses, first, second) => {
  const source = clauses + ". Take 1 tablet by mouth daily";
  const p = parseSig(source, { symptomMap: {
    first: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "stone" } },
    second: { text: "gem", aliases: ["sapphire"], coding: { system: "urn:test:scope", code: "gem" } }
  } });
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(a => source.slice(a.span.start, a.span.end))).toEqual(["clean skin", "wash hands", "rinse the eye"]);
    expect(graph?.relations?.map(r => [r.kind, r.toActionIndex, r.condition?.coding?.code ?? r.condition?.text]))
      .toEqual([["if", 0, first], ["if", 1, second], ["if", 2, "needed"]]);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[1].route?.coding?.[0].code).toBe("26643006");
    expect(rows[1].schedule?.recurrence?.frequency).toBe(1);
    expect(rows[1].asNeeded).toBeFalsy();
  }
});

it.each([
  ["If irritated, clean skin. If redness develops, wash hands. If needed, rinse the eye.", ["clean skin", "wash hands", "rinse the eye"], ["irritated", "redness develops", "needed"]],
  ["If flagstone, wash hands. If sapphire, clean skin.", ["wash hands", "clean skin"], ["flagstone", "sapphire"]],
  ["If irritated, clean skin; if redness develops, wash hands; if needed, rinse the eye;", ["clean skin", "wash hands", "rinse the eye"], ["irritated", "redness develops", "needed"]],
  ["If flagstone, wash hands; if sapphire, clean skin;", ["wash hands", "clean skin"], ["flagstone", "sapphire"]]
] as const)("retains each guarded sentence before a separate measured instruction: %s", (prefix, actions, guards) => {
  const source = prefix + " Take 1 tablet by mouth daily";
  const p = parseSig(source, { symptomMap: {
    first: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "stone" } },
    second: { text: "gem", aliases: ["sapphire"], coding: { system: "urn:test:scope", code: "gem" } }
  } });
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(actions.length + 1);
    for (let i = 0; i < actions.length; i++) {
      const graph = rows[i].syntax?.instructionGraph;
      expect(graph?.actions.map(a => source.slice(a.span.start, a.span.end))).toEqual([actions[i]]);
      expect(graph?.relations?.map(r => [r.kind, r.toActionIndex, r.condition?.text])).toEqual([["if", 0, guards[i]]]);
      if (guards[0] === "flagstone") expect(graph?.relations?.[0].condition?.coding?.code).toBe(i === 0 ? "stone" : "gem");
      expect(rows[i].amounts).toBeUndefined();
    }
    const dose = rows[actions.length];
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(dose.route?.coding?.[0].code).toBe("26643006");
    expect(dose.schedule?.recurrence?.frequency).toBe(1);
    expect(dose.asNeeded).toBeFalsy();
  }
});
