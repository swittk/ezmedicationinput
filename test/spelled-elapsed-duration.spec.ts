import { describe, expect, it } from "vitest";
import { type InstructionActionRealizationInput } from "../src/instruction-action-locale-adapter";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/instruction-locale-providers";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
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

describe("a selected Activity following a location", () => {
  it.each([
    ["Apply 1 g to skin 30 minutes before station round", 1, 30, "before", "ward-round", "station round", "station round"],
    ["Instill 3 drops in left eye 15 minutes after bathing", 3, 15, "after", "129002005", "bathing", "อาบน้ำ"],
    ["หยอด 2 หยด ในตาขวา 30 นาที หลังอาบน้ำ", 2, 30, "after", "showering", "showering", "อาบน้ำ"],
    ["Apply 1 g to skin five minutes before showering", 1, 5, "before", "showering", "showering", "อาบน้ำ"]
  ] as const)("places the original displacement on the selected Activity only once: %s",
    (source, amount, minutes, relation, code, en, th) => {
      const parsed = parseSig(source, { instructionConceptMap: {
        "station round": { code: "ward-round", display: "station round", role: AdviceArgumentRole.Activity,
          coding: { system: "urn:hospital", code: "ward-round" } }
      } });
      const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
        fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
        const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(rows).toHaveLength(1);
        expect(rows[0].amounts[0].quantity?.value).toBe(amount);
        expect(rows[0].schedule?.recurrence?.activityTiming).toMatchObject([
          { relation, offset: minutes, activity: { coding: { code } } }
        ]);
        for (const [locale, word] of [["en", en], ["th", th]] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text.split(word)).toHaveLength(2);
          expect(text.split(String(minutes))).toHaveLength(2);
        }
        expect(nextDueDoses(input, {orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 3})).toEqual([]);
      }
    });

  it("does not assign a procedure's own duration again to its Activity", () => {
    const parsed = parseSig("Rinse mouth with saline five minutes after showering.");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      const args = row.syntax?.instructionGraph?.actions[0].args;
      expect(args?.filter(a => a.role === AdviceArgumentRole.Duration)).toMatchObject([
        { quantity: { value: 5, unit: "min" } }
      ]);
      expect(args?.find(a => a.role === AdviceArgumentRole.Activity)?.relation).toBe("after");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).match(/5 minutes/gu))
        .toHaveLength(1);
    }
  });
});

describe("a selected Time and an independently authored Course on the same Action", () => {
  const fresh = (parsed: ReturnType<typeof parseSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))];

  it.each([
    ["Instill 3 drops in left eye 15 minutes after bathing for 3 days.", 3, 15, "left eye", "129002005"],
    ["หยอด 2 หยด ในตาขวา 30 นาที หลังอาบน้ำ เป็นเวลา 3 วัน.", 2, 30, "right eye", "showering"]
  ] as const)("keeps the offset separate from the course: %s", (source, dose, offset, site, activity) => {
    for (const input of fresh(parseSig(source))) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity.value).toBe(dose);
      expect(rows[0].target?.text).toBe(site);
      const recurrence = rows[0].schedule?.recurrence;
      expect(recurrence?.courseLength?.value).toBe(3);
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
      expect(recurrence?.activityTiming).toHaveLength(1);
      expect(recurrence?.activityTiming?.[0]).toMatchObject({ relation: "after", offset,
        activity: { coding: { code: activity } } });
    }
  });

  it("preserves the procedure duration and following course on either side of a registered Activity", () => {
    const parsed = parseSig("Rinse mouth with saline for 5 minutes after round for review for 2 weeks.", {
      instructionConceptMap: { "round for review": { code: "round-review", display: "round for review", role: "activity",
        coding: { system: "urn:clinic", code: "round-review" } } }
    });
    for (const input of fresh(parsed)) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      const args = row.syntax?.instructionGraph?.actions?.[0].args ?? [];
      expect(args.filter(arg => arg.role === "duration").map(arg => arg.quantity))
        .toEqual([{ value: 5, unit: "min" }, { value: 2, unit: "wk" }]);
      expect(args.find(arg => arg.role === "activity")).toMatchObject({ text: "round for review",
        relation: "after", coding: { code: "round-review" } });
    }
  });

  it("does not divide a whole registered concept just because its last words resemble a course", () => {
    const parsed = parseSig("Apply 1 g to skin 30 minutes before bathing for 3 days.", {
      instructionConceptMap: { "bathing for 3 days": { code: "whole", display: "bathing for 3 days", role: "activity",
        coding: { system: "urn:clinic", code: "whole" } } }
    });
    for (const input of fresh(parsed)) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.activityTiming?.[0]).toMatchObject({ offset: 30, activity: { coding: { code: "whole" } } });
      expect(recurrence?.courseLength).toBeUndefined();
    }
  });
});
