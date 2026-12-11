import { describe, expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter, toFhirR5Dosages, formatSig, hasUntranslatedText, importCanonicalCourse, parseSig } from "../src/index";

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
    let calls = 0;
    try {
      registerInstructionActionLocaleAdapter({ ...stock, bodySiteLaterality(text, side) {
        calls++;
        return stock.bodySiteLaterality!(text, side);
      } });
      checkScope(source);
      expect(calls).toBe(0);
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
      checkScope(source);
      const explicit = "do not eat or do not smoke";
      checkScope(explicit);
      expect(received).toContainEqual([source, "smoke", undefined]);
      expect(received).toContainEqual([explicit, "do not smoke", true]);
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });

  it("propagates the first error from the opaque body renderer", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    const failed = new Error("negated wording failed");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, renderNegated(input, body) {
        if (body === "smoke") throw failed;
        return stock.renderNegated(input, body);
      } });
      expect(() => parseSig(source)).toThrow(failed);
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });
});
