import { describe, expect, it } from "vitest";
import { type InstructionActionRealizationInput } from "../src/instruction-action-locale-adapter";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/instruction-locale-providers";
import { formatSig, importCanonicalCourse, parseSig } from "../src";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter, type AdviceLocaleRealizationInput } from "../src/advice-locale-adapter";

describe("spelled elapsed Duration retains its clinical owner", () => {
  it("keeps one five-minute procedural wait across native and fresh wire inputs", () => {
    const source = "Wait five minutes between eye drops";
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].fhir.doseAndRate).toBeUndefined();
    expect(parsed.items[0].fhir.timing?.repeat?.frequency).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.lemma).toBe("wait");
      expect(actions[0].args).toHaveLength(2);
      expect(actions[0].args.find(argument => argument.role === "duration")).toMatchObject({
        text: "five minutes", quantity: { value: 5, unit: "min" }, span: { start: 5, end: 17 }
      });
      expect(actions[0].args.find(argument => argument.role === "activity")).toMatchObject({
        text: "eye drops", conceptId: "eye_drop_administration", span: { start: 26, end: 35 }
      });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/^Wait (?:for )?5 minutes between eye drops\.$/u);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/รอ.*5.*นาที.*ระหว่าง.*การหยอดตา/u);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a spelled Activity offset once and independent of administration frequency", () => {
    const parsed = parseSig("Take 1 tablet five minutes before showering");
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.items[0].fhir.timing?.repeat?.frequency).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const rendered = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(rendered.split("5 minutes before showering")).toHaveLength(2);
      expect(rendered).toContain("Take 1 tablet");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains the registered object selected by the wait's Between relation", () => {
    for (const source of ["Wait three minutes between doses", "Wait 10 seconds between doses"]) {
      const parsed = parseSig(source);
      expect(parsed.items).toHaveLength(1);
      expect(parsed.items[0].fhir.doseAndRate).toBeUndefined();
      expect(parsed.items[0].fhir.timing?.repeat?.frequency).toBeUndefined();
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input);
        const course = importCanonicalCourse(input);
        const actions = course.stages.flatMap(stage => stage.administrations)
          .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        expect(actions).toHaveLength(1);
        expect(actions[0].predicate.lemma).toBe("wait");
        expect(actions[0].relation).toBe("between");
        expect(actions[0].args.find(argument => argument.role === "object"))
          .toMatchObject({ text: "doses", conceptId: "medication-dose" });
        const rendered = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(rendered).toMatch(/^Wait (?:for )?(?:3 minutes|10 seconds) between .*dose/u);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toMatch(/รอ.*(?:3|10).*(?:นาที|วินาที).*ระหว่าง.*ยา/u);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });
  it("passes the full Activity offset to registered wording and displays it once in either locale", () => {
    const parsed = parseSig("Take 1 tablet 30 minutes before showering");
    const input = parsed.meta.canonical.course!;
    const originalInput = JSON.stringify(input);
    for (const locale of ["en", "th"] as const) {
      const stock = getAdviceLocaleAdapter(locale);
      const calls: AdviceLocaleRealizationInput[] = [];
      registerAdviceLocaleAdapter({ ...stock, realize(value) {
        calls.push(value);
        return stock.realize(value);
      } });
      try {
        const rendered = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(rendered.match(/30/gu)).toHaveLength(1);
        expect(rendered).toContain(locale === "en" ? "showering" : "อาบน้ำ");
        expect(calls.some(call =>
          call.frame.args.some(argument => argument.role === "duration" && argument.text.includes("30")) &&
          call.frame.args.some(argument => argument.role === "activity" && argument.text.includes("shower"))))
          .toBe(true);
        expect(JSON.stringify(input)).toBe(originalInput);
      } finally { registerAdviceLocaleAdapter(stock); }
    }
  });
  it("preserves the existing Time-output request when only Activity display coverage is needed", () => {
    const input = parseSig("Take 1 tablet 30 minutes before showering").meta.canonical.course!;
    for (const locale of ["en", "th"] as const) {
      const stock = getInstructionActionLocaleAdapter(locale);
      const calls: InstructionActionRealizationInput[] = [];
      registerInstructionActionLocaleAdapter({ ...stock, selectLexicalRealization(value) {
        calls.push(value);
        return stock.selectLexicalRealization?.(value) ?? value;
      } });
      try {
        formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(calls.length).toBeGreaterThan(0);
        for (const call of calls) expect(call.timeWasRendered).toBeUndefined();
      } finally { registerInstructionActionLocaleAdapter(stock); }
    }
  });
});
