import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, formatSig, importCanonicalCourse } from "../src";
import * as review628220 from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6282200340 measured wording and selected clinical arguments", () => {
  const A = AdviceArgumentRole, R = AdviceRelation, F = review628220.AdviceForce;
  function checkGraph(graph: review628220.CanonicalInstructionGraph, check: (
    saved: review628220.CanonicalInstructionGraph, render: (locale: string) => string
  ) => void) {
    const original = structuredClone(graph);
    const r5 = fresh([{ extension: [review628220.buildInstructionGraphExtension(graph)!] }]);
    const native = importCanonicalCourse(r5);
    for (const input of [native, r5, fresh(review628220.projectCanonicalCourse(native).fhirNext)]) {
      const before = structuredClone(input);
      const saved = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      check(saved, locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
      expect(input).toStrictEqual(before);
    }
    expect(graph).toStrictEqual(original);
  }

  it("I09 retains the measured lead before a supplied meal or clock with a weekday list", () => {
    for (const [anchor, label, expected] of [
      ["CM", "breakfast every Monday and Thursday", "15 minutes before breakfast every Monday and Thursday"],
      ["08:00", "08:00 every Monday and Thursday", "15 minutes before 08:00 every Monday and Thursday"],
      ["CM", "breakfast every Monday, Wednesday, and Friday", "15 minutes before breakfast every Monday, Wednesday, and Friday"],
      ["CM", "breakfast every Monday", "15 minutes before breakfast every Monday"],
      ["CM", "15 minutes before breakfast every Monday and Thursday", "15 minutes before breakfast every Monday and Thursday"]
    ]) {
      const time = { role: A.Time, text: label, normalized: anchor, relation: R.Before,
        quantity: { value: 15, unit: "min" }, i18n: { en: label } };
      checkGraph({ sourceLocale: "en", sourceText: "", actions: [{
        force: F.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: A.Object, text: "the clinic" }, time]
      }] }, (graph, render) => {
        expect(graph.actions[0].args[1]).toMatchObject(time);
        const text = render("en");
        expect(text).toContain("Call the clinic " + expected);
        expect(text.match(/15 minutes before/gu)).toHaveLength(1);
      });
    }
  });

  it("I10 keeps the administered volume distinct from the concentration denominator", () => {
    for (const kind of ["spanless", "disjoint", "shared"]) {
      const shared = kind === "shared";
      const theme = shared ? "5 mL oral solution" : "oral solution (5 mg per 5 mL)";
      const source = shared ? "Give " + theme : "Give 5 mL " + theme;
      const start = source.indexOf(theme);
      checkGraph({ sourceLocale: "en", sourceText: source, actions: [{
        force: F.Instruction, sourceText: source, span: { start: 0, end: source.length },
        predicate: { lemma: "give", display: "Give", semanticClass: "administration", realizer: "default", i18n: { th: "ให้" } },
        args: [
          { role: A.Amount, text: "5 mL", quantity: { value: 5, unit: "mL" },
            ...(kind === "spanless" ? {} : { span: { start: 5, end: 9 } }) },
          { role: A.Theme, text: theme, i18n: { th: theme },
            ...(kind === "spanless" ? {} : { span: { start, end: start + theme.length } }) }
        ]
      }] }, (graph, render) => {
        expect(graph.actions[0].args).toMatchObject([
          { role: A.Amount, quantity: { value: 5, unit: "mL" } }, { role: A.Theme, text: theme }
        ]);
        const th = render("th");
        expect(th).toContain(theme);
        expect(th.split("5 มิลลิลิตร").length - 1).toBe(shared ? 0 : 1);
        expect(th.split("5 mL").length - 1).toBe(1);
      });
    }
  });

  it("B06 covers one typed inline dizziness trigger only on the matching textless If edge", () => {
    for (const kind of ["same", "different", "unless"]) {
      const dizziness = { role: A.Condition, text: "dizziness",
        coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
        i18n: { en: "dizziness", th: "เวียนศีรษะ" } };
      const condition = kind === "different" ? { role: A.Condition, text: "nausea",
        i18n: { en: "nausea", th: "คลื่นไส้" } } : dizziness;
      const relation = kind === "unless" ? R.Unless : R.If;
      checkGraph({ sourceText: "", sourceLocale: "en", actions: [{
        force: F.Warning, polarity: AdvicePolarity.Negate, predicate: { lemma: "drive", semanticClass: "activity" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ ...dizziness, relation: R.If }]
      }], relations: [{ kind: relation, toActionIndex: 0, condition }] }, (graph, render) => {
        const en = render("en");
        expect(en).toContain("Do not drive");
        expect(en).toContain("if dizziness");
        if (kind === "same") {
          expect(en.match(/dizziness/gu)).toHaveLength(1);
          const th = render("th");
          expect(th).toContain("ห้ามขับรถ");
          expect(th.match(/เวียนศีรษะ/gu)).toHaveLength(1);
        } else expect(en).toContain(kind === "different" ? "if nausea" : "unless dizziness");
        expect(graph.relations?.[0]).toMatchObject({ kind: relation, condition: { text: condition.text } });
        expect(graph.actions[0].args[0]).toMatchObject({ role: A.Condition, relation: R.If, text: "dizziness" });
      });
    }
  });
});
