import { describe, expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter, toFhirR5Dosages, nextDueDoses, formatSig, hasUntranslatedText, importCanonicalCourse, parseSig } from "../src/index";
import { parseClauseSign } from "../src/parser";

describe("overt and inherited prohibitions on an unresolved coordinate", () => {
  it.each([
    "do not eat, drink, or do not smoke",
    "do not eat or smoke",
    "do not eat or do not smoke after taking",
    "do not drink water or do not smoke if dizzy"
  ])("retains one opaque warning across the course and both wires: %s", warning => {
    const parsed = parseSig("Take 1 tablet daily; " + warning);
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value));
      const course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(s => s.administrations.flatMap(a => a.syntax?.instructionGraph?.actions ?? []));
      expect(actions.some(a => a.predicate.lemma === "smoke" || a.sourceText.includes("smoke"))).toBe(false);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/smoke/igu)).toHaveLength(1);
      expect(en).toMatch(/do not smoke/i);
      expect(en).not.toMatch(/do not do not/i);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });
});

describe("opaque coordination with registered wording", () => {
  const source = "do not eat or smoke";

  function checkScope(text: string) {
    const parsed = parseSig(text);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(frame => frame.sourceText)).toEqual(["do not eat"]);
      expect(graph.coverage?.complete).toBe(false);
      expect(graph.opaqueSpans?.map(span => span.text)).toContain(text.slice(11));
      const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(label.match(/smoke/gi)).toHaveLength(1);
      expect(label).toMatch(/do not smoke/i);
      expect(label).not.toMatch(/do not do not/i);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  }

  it("keeps the unknown operand opaque when only a body site callback is registered", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, bodySiteLaterality(text, side) {
        return stock.bodySiteLaterality!(text, side);
      } });
      checkScope(source);
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });

  it("supplies the complete directive to a renderer without extending its understood Action", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    const received: unknown[] = [];
    try {
      registerInstructionActionLocaleAdapter({ ...stock, renderNegated(input, body) {
        received.push([input.frame.sourceText, body, input.completeActionNegated]);
        return stock.renderNegated(input, body);
      } });
      expect(parseClauseSign(source)).toBeDefined();
      expect(received).not.toContainEqual([source, "smoke", undefined]);
      checkScope(source);
      const explicit = "do not eat or do not smoke";
      checkScope(explicit);
      expect(received).toContainEqual([source, "smoke", undefined]);
      expect(received).toContainEqual([explicit, "do not smoke", true]);
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });

  it("uses registered wording for the inherited prohibition on the unresolved operand", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, renderNegated(input, body) {
        if (body === "smoke") return "avoid smoking";
        return stock.renderNegated(input, body);
      } });
      const result = parseSig(source);
      for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
        const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(label.match(/avoid smoking/gi)).toHaveLength(1);
        expect(label).not.toMatch(/do not avoid/i);
      }
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });
});

it.each(["or", "and"])("keeps a known warning and its separate opaque %s operand on the original dose", op => {
  const text = "Take 1 tablet at 08:00. Do not drive, drink alcohol, " + op + " operate machinery.";
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1]);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["drive", "negate"], ["drink", "negate"]]);
    expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ role: "substance", conceptId: "alcohol" }));
    expect(graph.opaqueSpans?.map(s => s.text)).toEqual([op + " operate machinery"]);
    expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
  }
});


it("keeps a coordinated Object under the same warning when its right operand is not a signed action", () => {
  const parsed = parseSig("Take 1 tablet daily; do not drink water or apple juice if dizzy.");
  for (const data of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const graph = importCanonicalCourse(JSON.parse(JSON.stringify(data))).stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => [a.predicate.lemma, a.polarity, a.args.map(v => v.text)]))
      .toEqual([["drink", "negate", ["water or apple juice"]]]);
    expect(graph.relations?.map(edge => [edge.kind, edge.toActionIndex])).toEqual([["if", 0]]);
  }
});
