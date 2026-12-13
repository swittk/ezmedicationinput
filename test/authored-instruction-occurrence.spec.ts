import { describe, expect, it } from "vitest";
import { formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, registerInstructionActionLocaleAdapter } from "../src/index";
import { rememberDisplayedWarning } from "../src/instruction-occurrence";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { shiftCanonicalSigClauses } from "../src/ir";
import { AdviceForce, AdvicePolarity, type CanonicalInstructionGraph } from "../src/types";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const occurrences = (text: string, wording: string): number => text.toLowerCase().split(wording).length - 1;

describe("authored instruction occurrence ownership", () => {
  it("keeps an opaque occurrence separate from the same words in a later indication with a registered adapter", () => {
    const original = getInstructionActionLocaleAdapter("en");
    const source = "Take 1 tablet daily. Qzxva. Take 2 tablets if qzxva";
    try {
      registerInstructionActionLocaleAdapter({
        ...original,
        continuationText(text, understood) { return original.continuationText(text, understood); }
      });
      const parsed = parseSig(source, { locale: "en" });
      expect(parsed.items).toHaveLength(2);
      for (const row of parsed.items) expect(occurrences(row.longText, "qzxva")).toBe(1);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(occurrences(text, "qzxva")).toBe(2);
      }
      for (const count of [1, 2]) {
        const repeated = parseSig("Apply to arm and leg." + " Do not ingest.".repeat(count));
        const text = formatSig(fresh(repeated.fhirNext), "long", { locale: "en", realizationMode: "normalized" });
        expect(occurrences(text, "do not ingest")).toBe(count);
      }
    } finally {
      registerInstructionActionLocaleAdapter(original);
    }
  });

  it.each([
    ["Rinse with clean water before use; rinse with clean water after use", "before", "after"],
    ["Rinse with clean water after use; rinse with clean water before use", "after", "before"],
    ["Rinse with clean water after use; rinse with clean water after use", "after", "after"],
    ["ล้างด้วยน้ำสะอาดก่อนใช้ แล้วล้างด้วยน้ำสะอาดหลังใช้", "before", "after"]
  ] as const)("retains each selected Activity on its own procedure: %s", (source, first, second) => {
    const parsed = parseSig(source, { locale: source.startsWith("Rinse") ? "en" : "th" });
    const thai = (relation: string) => relation === "before" ? "ก่อนใช้" : "หลังใช้";
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase().match(/rinse with clean water (?:before|after) use/gu))
        .toEqual([first, second].map(word => `rinse with clean water ${word} use`));
      expect(th.match(/ล้างด้วยน้ำสะอาด(?:ก่อน|หลัง)ใช้/gu))
        .toEqual([first, second].map(word => `ล้างด้วยน้ำสะอาด${thai(word)}`));
      expect(th).not.toMatch(/[a-z]/iu);
      expect(en).not.toMatch(/[ก-๙]/u);
    }
  });

  it.each([
    ["Use after meals; rinse with clean water after use", ["after"]],
    ["Take 1 tablet after meals; rinse with clean water before use", ["before"]],
    ["Use after meals; rinse with clean water after use; rinse with clean water before use", ["after", "before"]]
  ] as const)("keeps selected arguments on the same action after a primary administration in %s", (source, order) => {
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/rinse with clean water (?:before|after) use/gu))
        .toEqual(order.map(when => `rinse with clean water ${when} use`));
      expect(th.match(/ล้างด้วยน้ำสะอาด(?:ก่อน|หลัง)ใช้/gu))
        .toEqual(order.map(when => when === "before" ? "ล้างด้วยน้ำสะอาดก่อนใช้" : "ล้างด้วยน้ำสะอาดหลังใช้"));
      expect(occurrences(en, "rinse")).toBe(order.length);
      expect(occurrences(th, "ล้าง")).toBe(order.length);
      expect(th).not.toMatch(/[a-z]/iu);
    }
  });

  it("retains separately translated pieces of the same selected action", () => {
    const course = fresh(parseSig("Use after meals; rinse with clean water after use").meta.canonical.course!);
    const rows = course.stages[0].administrations[0].syntax!.additionalInstructions!;
    rows[0].i18n = { th: "ชำระด้วยน้ำสะอาด" };
    rows[1].i18n = { th: "เมื่อใช้เสร็จแล้ว" };
    const th = formatSig(course, "long", { locale: "th", realizationMode: "normalized" });
    expect(occurrences(th, "ชำระด้วยน้ำสะอาด")).toBe(1);
    expect(occurrences(th, "เมื่อใช้เสร็จแล้ว")).toBe(1);
  });

  it("keeps a distinct authored translation on the selected occurrence", () => {
    const course = fresh(parseSig("Rinse with clean water before use; rinse with clean water after use").meta.canonical.course!);
    const row = course.stages[0].administrations[0].syntax!.additionalInstructions![0];
    row.i18n = { th: "ชำระด้วยน้ำสะอาดก่อนใช้" };
    expect(formatSig(course, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ชำระด้วยน้ำสะอาดก่อนใช้; ล้างด้วยน้ำสะอาดหลังใช้.");
  });

  it("shares one authored warning group across dose phases and both wire versions", () => {
    const parsed = parseSig("1 tablet twice daily for 7 days then 1 tablet daily; do not crush or chew.");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)
        .map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(occurrences(english, "crush")).toBe(1);
      expect(occurrences(english, "chew")).toBe(1);
      expect((formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
        .match(/ห้าม/gu) ?? []).length).toBe(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    ["Apply to arm and leg where itchy. Do not ingest.", 1, 1],
    ["Apply to arm and leg. Do not ingest. Do not ingest.", 2, 2],
    ["Apply to arm and leg. Do not ingest. Then apply to hand and foot. Do not ingest.", 2, 1]
  ] as const)("keeps each opaque warning occurrence once per course and complete on each row: %s",
    (source, courseCount, rowCount) => {
      const p = parseSig(source);
      expect(occurrences(p.longText, "do not ingest")).toBe(courseCount);
      for (const input of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext)]) {
        const before = JSON.stringify(input);
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(occurrences(text, "do not ingest")).toBe(courseCount);
        }
        expect(JSON.stringify(input)).toBe(before);
      }
      for (const row of p.fhir) {
        const text = formatSig(fresh(row), "long", { locale: "en", realizationMode: "normalized" });
        expect(occurrences(text, "do not ingest")).toBe(rowCount);
      }
    });

  it("retains separate identical warnings at their independently authored source ranges", () => {
    const parsed = parseSig("1 tablet twice daily for 7 days. Do not crush. Then 1 tablet daily. Do not crush.");
    const ids = new Set<string>();
    for (const stage of parsed.meta.canonical.course!.stages)
      for (const member of stage.administrations)
        for (const action of member.syntax?.instructionGraph?.actions ?? [])
          if (action.predicate.lemma === "crush") {
            expect(action.authoredOccurrenceId).toBeDefined();
            ids.add(action.authoredOccurrenceId!);
          }
    expect(ids.size).toBe(2);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(occurrences(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), "crush")).toBe(2);
  });

  it.each([1, 2])("preserves %s authored selective-dose warnings across split administration views", count => {
    const warning = "If dizzy, do not take the 1-tablet morning dose";
    const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 for 4 doses. " + (warning + ". ").repeat(count).trim());
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(occurrences(text, "do not take the 1-tablet morning dose")).toBe(count);
      expect(text).toContain("1 tablet orally at 8:00 am unless dizziness");
    }
  });

  it("shares overlapping warning scopes by each authored occurrence", () => {
    const parsed = parseSig("Take 1 tablet at 12:00 do not take with food, then 2 tablets at 16:00; do not take with food");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(occurrences(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), "do not take with food")).toBe(2);
      expect((formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).match(/ห้าม/gu) ?? []).length).toBe(2);
    }
  });

  it("shares a composite warning without erasing the separately authored matching action", () => {
    const parsed = parseSig("Take 1 tablet at 12:00; do not crush, then 2 tablets at 16:00; do not crush or chew");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(occurrences(text, "crush")).toBe(2);
      expect(occurrences(text, "chew")).toBe(1);
    }
  });

  it("keeps authored identity through internal span rebasing and binding-proof changes", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 for 4 doses. If dizzy, do not take the 1-tablet morning dose.");
    const clauses = parsed.meta.canonical.course!.stages.flatMap(stage =>
      stage.administrations.map(member => member.syntax!));
    const identities = clauses.flatMap(clause => clause.instructionGraph!.actions.map(action => action.authoredOccurrenceId));
    expect(identities.every(identity => identity !== undefined)).toBe(true);
    expect(new Set(identities).size).toBe(1);
    for (const clause of clauses) {
      const detached = fresh(clause);
      shiftCanonicalSigClauses([detached], 1000);
      for (const relation of detached.instructionGraph?.relations ?? [])
        relation.targetBindingComplete = !relation.targetBindingComplete;
      detached.sourceProjectionVerified = false;
      detached.instructionGraph!.sourceProjectionVerified = false;
      expect(detached.instructionGraph!.actions.map(action => action.authoredOccurrenceId))
        .toEqual(clause.instructionGraph!.actions.map(action => action.authoredOccurrenceId));
    }
  });

  it("preserves occurrence identity and unknown field annotations through the existing graph extension", () => {
    const graph: CanonicalInstructionGraph = {
      actions: [{
        authoredOccurrenceId: "13:25:crush",
        force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "crush" }, args: [],
        span: { start: 0, end: 12 }, sourceText: "Do not crush",
        sourceExtensions: [
          { url: "authoredOccurrenceId", id: "field-annotation", valueString: "13:25:crush" },
          { url: "foreign-clinical-note", valueString: "retain this supplied value" }
        ]
      }],
      sourceText: "Do not crush", primaryOwnership: {},
      coverage: { complete: true, understoodCharacters: 12, opaqueCharacters: 0, ratio: 1 }
    };
    const wire = buildInstructionGraphExtension(graph)!;
    const imported = parseInstructionGraphExtension(fresh([wire]))!;
    expect(imported.actions[0].authoredOccurrenceId).toBe("13:25:crush");
    const restored = buildInstructionGraphExtension(imported)!;
    const action = restored.extension!.find(field => field.url === "action")!;
    expect(action.extension!.find(field => field.url === "authoredOccurrenceId"))
      .toMatchObject({ id: "field-annotation", valueString: "13:25:crush" });
    expect(action.extension).toContainEqual({ url: "foreign-clinical-note", valueString: "retain this supplied value" });
  });

  it("does not invent shared identity for independent wire instructions without one", () => {
    const graph: CanonicalInstructionGraph = {
      actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "crush" }, args: [], span: { start: 0, end: 12 }, sourceText: "Do not crush" }],
      sourceText: "Do not crush", primaryOwnership: {},
      coverage: { complete: true, understoodCharacters: 12, opaqueCharacters: 0, ratio: 1 }
    };
    const imported = parseInstructionGraphExtension(fresh([buildInstructionGraphExtension(graph)!]))!;
    expect(imported.actions[0].authoredOccurrenceId).toBeUndefined();
    const displayed = new Set<string>();
    rememberDisplayedWarning(displayed, imported.actions[0]);
    expect(displayed.size).toBe(0);
    const component = () => ({
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      additionalInstruction: [{ text: "Do not crush" }],
      extension: [buildInstructionGraphExtension(graph)!]
    });
    const r5 = [component(), component()];
    const r6 = { step: [{ component: [component(), component()] }] };
    for (const input of [r5, r6])
      expect(occurrences(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), "crush")).toBe(2);
  });
});
