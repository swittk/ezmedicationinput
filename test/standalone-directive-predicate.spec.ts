import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const provider: ParseOptions = { instructionActionMap: { wardpage: {
  code: "wardpage", display: "Page the ward", semanticClass: "communicate", procedural: true,
  argumentParser: "object-duration", argumentParserConfig: { directObjectCategory: "recipient" },
  realizer: "object-duration"
} } };

it.each([
  ["Call clinic if dizzy", "call", "dizzy", "404640003"],
  ["Notify your doctor if fever persists", "notify", "fever persists", "386661006"],
  ["Wardpage the clinic if dizzy", "wardpage", "dizzy", "404640003"],
  ["Avoid contact with eyes if dizzy", "avoid", "dizzy", "404640003"],
  ["โทรหาคลินิกถ้าเวียนศีรษะ", "call", "เวียนศีรษะ", "404640003"],
  ["Call the clinic if quorvexa", "call", "quorvexa", undefined],
] as const)("keeps the authored condition on its own directive: %s", (source, lemma, condition, code) => {
  const p = parseSig(source, provider);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts ?? []).toHaveLength(0);
    expect(rows[0].asNeeded).toBeFalsy();
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0].predicate.lemma).toBe(lemma);
    const edge = graph?.relations?.find(relation => relation.kind === "if");
    expect(edge?.toActionIndex).toBe(0);
    const leaf = edge?.condition && !("operator" in edge.condition) ? edge.condition : undefined;
    expect(leaf?.text).toBe(condition);
    expect(leaf?.coding?.code).toBe(code);
  }
});

it("does not apply the follow-up condition to either neighboring dose", () => {
  const p = parseSig("Take 1 tablet at 08:00. Notify your doctor if dizzy. Take 2 tablets at 21:00.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0]?.quantity.value, row.schedule?.recurrence?.clocks, !!row.asNeeded]))
      .toEqual([[1, ["08:00:00"], false], [undefined, undefined, false], [2, ["21:00:00"], false]]);
    const graph = rows[1].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: "notify" } }]);
    expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }]);
    expect(rows[0].syntax?.instructionGraph?.relations ?? []).toHaveLength(0);
    expect(rows[2].syntax?.instructionGraph?.relations ?? []).toHaveLength(0);
  }
});

it.each([
  ["Take 1 tablet if dizzy, call your doctor.", true, "call", "doctor"],
  ["Take 1 tablet, if dizzy call your doctor.", false, "call", "doctor"],
  ["Take 1 tablet, if dizzy, call your doctor.", false, "call", "doctor"],
  ["Take 1 tablet then if dizzy, call your doctor.", false, "call", "doctor"],
  ["Take 1 tablet if dizzy, wardpage the clinic.", true, "wardpage", "clinic"],
  ["กิน 1 เม็ดถ้าเวียนศีรษะ, โทรหาคลินิก", true, "call", "clinic"],
] as const)("distinguishes the indicated dose from an independently conditioned directive: %s",
  (source, indicatedDose, action, target) => {
    const p = parseSig(source, provider);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const copy = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const row = rows[0], graph = row.syntax?.instructionGraph;
      expect(row.amounts?.[0]?.quantity.value).toBe(1);
      expect(!!row.asNeeded).toBe(indicatedDose);
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0]).toMatchObject({ predicate: { lemma: action },
        args: [{ role: "object", conceptId: target }] });
      const scoped = graph?.relations?.find(edge => edge.kind === "if");
      if (indicatedDose) {
        expect(scoped).toBeUndefined();
        expect(JSON.stringify(copy)).toContain('"404640003"');
      } else {
        expect(scoped).toMatchObject({ toActionIndex: 0, condition: { coding: { code: "404640003" } } });
      }
    }
  });

it.each([". ", "; "])(
  "keeps a fronted follow-up condition on the selected Action across %s", separator => {
    const parsed = parseSig("Take 1 tablet at noon and 2 tablets at bedtime" + separator + "if dizzy wardpage the clinic.", provider);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
      expect(rows.slice(0, 2).map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
      expect(rows.slice(0, 2).map(row => row.schedule?.recurrence?.anchors)).toEqual([["NOON"], ["HS"]]);
      expect(rows.every(row => !row.asNeeded)).toBe(true);
      const recipient = rows.find(row => row.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "wardpage"));
      const query = { from: "2026-10-21T00:00:00Z", orderedAt: "2026-10-21T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(wire, { ...query, limit: 2 }))
        .toEqual(["2026-10-21T12:00:00+00:00", "2026-10-21T22:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
      expect(rows[0].syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
      expect(recipient?.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wardpage" } }]);
      expect(recipient?.syntax?.instructionGraph?.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "if", toActionIndex: 0, condition: expect.objectContaining({ coding: expect.objectContaining({ code: "404640003" }) }) })
      ]));
    }
  });

it.each([
  ["If dizzy call the clinic", "call", "if", "dizzy", "404640003"],
  ["Unless dizzy wash your hands", "wash", "unless", "dizzy", "404640003"],
  ["If SBP below 90 notify your doctor", "notify", "if", "SBP below 90", undefined],
  ["If unexpected wording wardpage the clinic", "wardpage", "if", "unexpected wording", undefined],
  ["ถ้าเวียนศีรษะโทรหาคลินิก", "call", "if", "เวียนศีรษะ", "404640003"],
] as const)("a terminal full stop keeps the actual scoped directive: %s", (source, lemma, kind, text, code) => {
  for (const ending of ["", "."]) {
    const p = parseSig(source + ending, provider);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, p.fhirNext, p.fhir, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts ?? []).toHaveLength(0);
      expect(rows[0].asNeeded).toBeFalsy();
      const graph = rows[0].syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { lemma } }]);
      const edge = graph?.relations?.find(relation => relation.kind === kind);
      expect(edge?.toActionIndex).toBe(0);
      const leaf = edge?.condition && !("operator" in edge.condition) ? edge.condition : undefined;
      expect(leaf?.text).toBe(text);
      expect(leaf?.coding?.code).toBe(code);
      if (text === "SBP below 90") expect(leaf?.measurement).toMatchObject({ name: "sbp", operation: "lt", value: 90 });
    }
  }
});

it.each([
  ["Take 1 tablet at noon and 2 tablets at bedtime, if dizzy wardpage the clinic.", "wardpage", true],
  ["Take 1 tablet at noon and 2 tablets at bedtime, notify your doctor if dizzy.", "notify", true],
  ["Take 1 tablet at noon and 2 tablets at bedtime, call the clinic.", "call", false],
  ["กิน 1 เม็ดตอนเช้า และ 2 เม็ดก่อนนอน, ถ้าเวียนศีรษะโทรหาคลินิก.", "call", true],
] as const)("keeps a complete follow-up after the last measured clause: %s", (source, lemma, guarded) => {
  const p = parseSig(source, provider);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
    expect(rows.every(row => !row.asNeeded)).toBe(true);
    expect(rows[0].syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    const graph = rows[1].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma } }]);
    if (guarded) expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0,
      condition: { coding: { code: "404640003" } } }]);
    else expect(graph?.relations ?? []).toHaveLength(0);
  }
});
