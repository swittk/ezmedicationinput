import { calculateTotalUnits, nextDueDoses, toFhirR5Dosages } from "../src/index";
import { describe, expect, it } from "vitest";
import { instructionActionLexicalCandidates } from "../src/instruction-action-parser";
import { AdviceArgumentRole } from "../src/types";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";

function representations(input: ReturnType<typeof parseSig>) {
  return [input.meta.canonical.course!, JSON.parse(JSON.stringify(input.fhir)), JSON.parse(JSON.stringify(input.fhirNext))];
}

describe("selected result and independent activity", () => {
  it.each([
    ["Rub until dry before use", "dry", "แห้ง", "before"],
    ["Rub until dry, before use", "dry", "แห้ง", "before"],
    ["Rub until completely dry after use", "completely dry", "แห้งสนิท", "after"],
    ["ถูจนแห้งก่อนใช้", "แห้ง", "แห้ง", "before"]
  ])("selects the criterion without an additional imperative for %s", (source, text, th, relation) => {
    const parsed = parseSig(source);
    for (const input of representations(parsed)) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(f => f.predicate.lemma)).toEqual(["rub"]);
      expect(graph.actions[0].args).toMatchObject([
        { role: "result", relation: "until", text },
        { role: "activity", relation, conceptId: "use" }
      ]);
      for (const arg of graph.actions[0].args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toContain("until " + (text === "completely dry" ? text : "dry") + " " + relation + " use");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    }
  });

  it("licenses the complete result without removing its homographic action heads", () => {
    const source = "Rub until dry before use. Dry hands.";
    const { frames } = instructionActionLexicalCandidates(source, { locale: "en" });
    expect(frames.map(f => [f.predicate.lemma, source.slice(f.span.start, f.span.end)])).toEqual([
      ["rub", "Rub until dry before use"], ["dry", "dry"], ["use", "use"], ["dry", "Dry hands"]
    ]);
    for (const input of representations(parseSig(source))) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["rub", "dry"]);
      expect(graph.actions[1].args[0]).toMatchObject({ role: "site", conceptId: "hands" });
    }
  });

  it.each([false, true])("joins successive adjuncts independent of result registration (%s)", registered => {
    const options = registered ? { instructionConceptMap: {
      tacky: { role: AdviceArgumentRole.Result, code: "clinic", display: "tacky", i18n: { th: "เหนียว" } }
    } } : undefined;
    for (const connector of [" ", " then "]) {
      const source = "Rub until tacky" + connector + "before use";
      for (const input of representations(parseSig(source, options))) {
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(graph.actions[0].args).toMatchObject([
          { role: "result", relation: "until", text: "tacky" },
          { role: "activity", relation: "before", conceptId: "use" }
        ]);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        if (connector === " ") expect(text).toContain("tacky before use");
        else {
          expect(graph.connectorSpans).toMatchObject([{ text: "then" }]);
          expect(text).not.toContain("tacky before use");
        }
      }
    }
  });

  it("keeps a coordinated command outside the avoidance criterion", () => {
    const parsed = parseSig("Apply 1 g cream BID; avoid skin contact until dry and wash hands");
    for (const input of representations(parsed)) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["apply", "avoid", "wash"]);
      expect(graph.actions[1].args[1]).toMatchObject({ role: "result", relation: "until", text: "dry" });
      expect(graph.actions[2].args[0]).toMatchObject({ role: "site", conceptId: "hands" });
    }
  });

  it("keeps an independently selected drying command", () => {
    const parsed = parseSig("Dry hands before use");
    for (const input of representations(parsed)) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions[0].predicate.lemma).toBe("dry");
      expect(graph.actions[0].args[0]).toMatchObject({ role: "site", conceptId: "hands" });
    }
  });

  it.each([["dry", "result"], ["your next visit", "time"], ["08:00", "time"]])(
    "selects the lexical role of the complement for %s", (target, role) => {
      const source = "Apply 1 g cream BID; avoid skin contact until " + target;
      for (const input of representations(parseSig(source))) {
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["apply", "avoid"]);
        expect(graph.actions[1].args).toMatchObject([
          { role: "object", text: "skin contact" }, { role, text: target, relation: "until" }
        ]);
      }
    });

  it.each([["before breakfast", "07:30"], ["at 08:00", "08:00"]])(
    "ends the result before the detached administration time %s", (time, clock) => {
      const source = "Apply 1 g cream BID. Avoid skin contact until dry, " + time;
      const parsed = parseSig(source);
      const start = "2027-01-01T00:00:00Z";
      const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };
      for (const input of [...representations(parsed), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
        const before = structuredClone(input);
        const row = importCanonicalCourse(input).stages[0].administrations[0];
        const actions = row.syntax!.instructionGraph!.actions;
        expect(actions.map(a => a.predicate.lemma)).toEqual(["apply", "avoid"]);
        expect(actions[1].args).toMatchObject([
          { role: "object", text: "skin contact" }, { role: "result", relation: "until", text: "dry" }
        ]);
        const span = actions[1].args[1].span!;
        expect(source.slice(span.start, span.end)).toBe("dry");
        expect(row.schedule?.recurrence?.frequency).toBe(2);
        expect(nextDueDoses(input, options)).toEqual(["2027-01-01T" + clock + ":00+00:00", "2027-01-02T" + clock + ":00+00:00"]);
        expect(() => calculateTotalUnits({ ...options, dosage: input, durationUnit: "d", durationValue: 2 })).toThrowError(
          expect.objectContaining({ code: "timing-required" }));
        expect(input).toEqual(before);
      }
    });

  it.each(["then before breakfast", ". Before breakfast"])(
    "keeps a standalone warning from creating an administration for %s", tail => {
      const source = "Avoid skin contact until dry" + (tail.startsWith(".") ? "" : " ") + tail;
      const parsed = parseSig(source);
      for (const input of [...representations(parsed), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
        const start = "2027-01-01T00:00:00Z";
        const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };
        const actions = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions;
        expect(actions.map(a => a.predicate.lemma)).toEqual(["avoid"]);
        expect(actions[0].args[1]).toMatchObject({ role: "result", relation: "until", text: "dry" });
        expect(nextDueDoses(input, options)).toEqual([]);
        expect(() => calculateTotalUnits({ ...options, dosage: input, durationUnit: "d", durationValue: 2 })).toThrowError(
          expect.objectContaining({ code: "missing-dose" }));
      }
    });

  it("uses caller-provided labels before the stock state", () => {
    const parsed = parseSig("Take 10 mL BID; rub until dry before use", {
      instructionConceptMap: { dry: { role: AdviceArgumentRole.Result, code: "clinic", display: "dry", i18n: { th: "ระบุ" } } }
    });
    for (const input of representations(parsed)) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions[0].args[0]).toMatchObject({ role: "result", conceptId: "clinic" });
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ระบุ");
    }
  });
});
