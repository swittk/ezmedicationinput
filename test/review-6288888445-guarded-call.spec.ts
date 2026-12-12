import { describe, expect, it } from "vitest";

import * as release624627 from "../src/index";

import { bodySiteTextWithLaterality as release624627Laterality } from "../src/body-site-lookup";

import { SNOMED_CT_BILATERAL_QUALIFIER_CODE as release624627Both } from "../src/snomed";

describe("FULL624627 complete selected wording and callback defaults", () => {
  const fixtures: any[] = [
  {
    "id": "guarded-call-same-branch",
    "finding": "B06",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.",
    "memberPreviews": true,
    "expected": {
      "kind": "guarded-call"
    }
  }
];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const guard = "(?:if|when)\\s+(?:your\\s+)?(?:systolic\\s+(?:BP|blood pressure)|SBP)\\s+(?:is\\s+)?(?:over|above|greater\\s+than|>)\\s*(?<![\\d.])100(?!\\d|\\.\\d)";
  const callInGuard = new RegExp("(?:" + guard +
    "\\s*,?\\s*(?:(?![.;]|\\b(?:if|when|otherwise|else)\\b).)*?\\bcall the clinic\\b(?=\\s*(?:[.;]|$))|" +
    "\\bcall the clinic\\s*,?\\s+" + guard + "(?=\\s*(?:[.;]|$)))", "iu");
  const negativeCall = /\b(?:do\s+not|don't|never|must\s+not|should\s+not|cannot|can't)\s+call\s+the\s+clinic\b/iu;
  const affirmativeCall = (text: string) => callInGuard.test(text) && !negativeCall.test(text);
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const savedFixture = structuredClone(fixture);
    const parsed = fixture.source === undefined ? undefined : release624627.parseSig(fixture.source);
    const savedParsed = parsed && structuredClone(parsed);
    let inputs: any[];
    if (fixture.configureRinse) {
      const native = structuredClone(release624627.importCanonicalCourse(parsed!));
      const object = native.stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args
        .find(argument => argument.role === "object")!;
      object.i18n = structuredClone(fixture.configureRinse);
      const projection = release624627.projectCanonicalCourse(native);
      inputs = [native, fresh(projection.fhir), fresh(projection.fhirNext)];
    } else inputs = parsed ? [parsed.meta.canonical.course, fresh(parsed.fhir), fresh(parsed.fhirNext)]
      : [release624627.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)];
    const stock = fixture.provider ? release624627.getInstructionActionLocaleAdapter("en") : undefined;
    const calls: Array<{ args: any[]; count: number }> = [];
    let selected: any;
    if (fixture.provider) {
      release624627.registerInstructionActionLocaleAdapter({ ...stock!, locale: "en",
        bodySiteLaterality: function(text, laterality) {
          calls.push({ args: Array.from(arguments), count: arguments.length });
          return fixture.provider.result;
        }
      });
      selected = release624627.getInstructionActionLocaleAdapter("en");
    }
    try {
      if (fixture.expected.kind === "bilateral") {
        const adapter = release624627.getInstructionActionLocaleAdapter("en");
        expect(release624627Laterality(fixture.expected.label, release624627Both, undefined, adapter))
          .toBe(fixture.expected.wording);
      }
      for (const input of inputs) {
        const before = structuredClone(input);
        const course = release624627.importCanonicalCourse(input), courseBefore = structuredClone(course);
        const member = course.stages[0].administrations[0];
        const texts = Object.fromEntries((["en", "th"] as const).map(locale => [locale,
          Object.fromEntries((["short", "long"] as const).map(style => [style,
            release624627.formatSig(input, style, { locale, realizationMode: "normalized" })
          ]))
        ])) as Record<"en" | "th", Record<"short" | "long", string>>;
        const expected = fixture.expected;
        if (expected.kind === "role") {
          const amount = member.amounts![0];
          expect(amount.role).toMatchObject(fixture.r5[0].doseAndRate[0].type);
          expect(expected.amountKind === "dose" ? amount.quantity : amount.rate)
            .toMatchObject({ value: 2, unit: expected.amountKind === "dose" ? "mg" : "mg/h" });
          for (const style of ["short", "long"] as const) {
            if (expected.qualified) {
              expect(texts.en[style]).toContain(expected.display);
              expect(texts.th[style]).toContain(expected.thai);
              expect(texts.th[style]).not.toContain(expected.display);
            } else {
              expect(texts.en[style]).toContain("Ordered rate:");
              expect(texts.en[style]).not.toContain("Rate (Ordered)");
            }
          }
        } else if (expected.kind === "bilateral") {
          expect(member.target?.text).toBe("both eyes");
          for (const style of ["short", "long"] as const) {
            const text = release624627.formatSig(input, style,
              { locale: "en", realizationMode: "normalized", pairedSiteWording: "both" });
            expect(text).toContain(expected.wording);
            expect(text).not.toContain("eyeses");
          }
        } else if (expected.kind === "period") {
          const limit = member.limits![0];
          expect(limit.amount).toMatchObject({ value: 4, unit: "tablet" });
          expect(limit.period).toMatchObject({ value: 1, unit: "day", system: "http://unitsofmeasure.org", code: "d" });
          if (expected.translated) {
            expect(limit.period).toMatchObject(fixture.r5[0].maxDosePerPeriod[0].denominator);
            for (const style of ["short", "long"] as const) {
              expect(texts.en[style]).toMatch(/\bmaximum:\s*4\s+(?:tablets?|tabs?)\s+(?:per|\/)\s+1 clinic dosing day\b/iu);
              expect(texts.th[style]).toMatch(/สูงสุด\s*4\s*เม็ด\s*(?:ต่อ|\/)\s*1 วันให้ยาตามคลินิก/u);
            }
          } else {
            expect(texts.en.long).not.toContain("clinic");
            expect(texts.th.long).not.toContain("คลินิก");
          }
        } else if (expected.kind === "guarded-call") {
          for (const wrong of [
            "If SBP is over 100, hold the before-breakfast dose, otherwise call the clinic.",
            "If SBP is over 100, hold the dose; else call the clinic.",
            "If SBP is over 100, do not call the clinic.",
            "Call the clinic now, and if SBP is over 100, hold the dose.",
            "If SBP is over 1000, call the clinic.",
            "If SBP is over 100, hold the before-breakfast dose and call the clinic unless you feel dizzy.",
            "Call the clinic if SBP is over 100 unless you feel dizzy."
          ]) expect(affirmativeCall(wrong)).toBe(false);
          for (const right of [
            "If SBP is over 100, hold the before-breakfast dose and call the clinic.",
            "Call the clinic if SBP is over 100."
          ]) expect(affirmativeCall(right)).toBe(true);
          const preBreakfastHold = /^(?:Choose one:\s*)?Take 1 tablet(?: orally)? 30 minutes before breakfast unless SBP\s*>\s*100(?=[.;](?!\d)|$)/iu;
          expect("Take 1 tablet 30 minutes before breakfast unless SBP > 100.").toMatch(preBreakfastHold);
          expect("Do not take 1 tablet 30 minutes before breakfast unless SBP > 100.").not.toMatch(preBreakfastHold);
          expect("If SBP is over 100, call the clinic.").not.toMatch(preBreakfastHold);
          expect("Take 1 tablet 30 minutes before breakfast unless SBP > 1000.").not.toMatch(preBreakfastHold);
          // Require the entire guarded option inside one pair of parentheses.
          // Check the same anchored dose and callback wording inside each arm.
          expect(texts.en.long).toMatch(/^Choose one: \([^()]+\) or (?:[^()]+|\([^()]+\))\.$/u);
          const branches = texts.en.long.slice("Choose one: ".length, -1).split(/\s+or\s+/iu)
            .map(arm => arm.startsWith("(") ? arm.slice(1, -1) : arm);
          const thai = texts.th.long.split(/\s+หรือ\s+/u);
          expect(thai).toHaveLength(2);
          expect(thai[0]).toMatch(/^เลือกอย่างใดอย่างหนึ่ง: \([^()]+เว้นแต่ SBP\s*>\s*100\.[^()]+\)$/u);
          expect(thai[1]).not.toMatch(/เว้นแต่|งด/u);
          for (const arm of thai) {
            expect(arm).toMatch(/ถ้า\s*SBP\s*>\s*100\s*ให้โทรติดต่อคลินิก\s*;\s*กลืนทั้งเม็ด/u);
          }
          expect(branches).toHaveLength(2);
          expect(branches[0]).toMatch(preBreakfastHold);
          expect(branches[1]).toContain("1 hour after breakfast");
          const afterBreakfast = /^Take 1 tablet(?: orally)? 1 hour after breakfast(?=[.;]|$)/iu;
          expect("Do not take 1 tablet orally 1 hour after breakfast.").not.toMatch(afterBreakfast);
          expect("Take 2 tablets orally 1 hour after breakfast.").not.toMatch(afterBreakfast);
          expect(branches[1]).toMatch(afterBreakfast);
          expect(branches[1]).not.toMatch(/\b(?:hold|unless)\b/iu);
          for (const branch of branches) expect(affirmativeCall(branch)).toBe(true);
          const graphs = course.stages.flatMap(stage => stage.administrations)
            .map(administration => administration.syntax?.instructionGraph).filter(Boolean);
          expect(graphs.some(graph => graph!.actions.some(action => action.predicate.lemma === "call"))).toBe(true);
        } else if (expected.kind === "range") {
          const range = member.amounts![0].range!;
          expect(range.low).toMatchObject(fixture.r5[0].doseAndRate[0].doseRange.low);
          expect(range.high).toMatchObject(fixture.r5[0].doseAndRate[0].doseRange.high);
          const low = /(?<![\d.])1(?![\d.])\s+small fingertip units\b/u;
          const high = /(?<![\d.])2(?![\d.])\s+large fingertip units\b/u;
          expect(texts.en.long).toMatch(low);
          expect(texts.en.long).toMatch(high);
          expect(low.test("11 small fingertip units")).toBe(false);
          expect(high.test("12 large fingertip units")).toBe(false);
          expect(release624627.hasUntranslatedText(input, "en")).toBe(false);
        } else if (expected.kind === "rinse") {
          expect(member.amounts![0].quantity).toMatchObject({ value: 5, unit: "mL" });
          for (const locale of ["en", "th"] as const) {
            const exact = locale === "en" ? /(?<![\d.])5(?![\d.])\s+mL\s+Clinic rinse solution\b/u
              : /(?<![\d.])5(?![\d.])\s*มิลลิลิตร\s*น้ำยาล้างของคลินิก/u;
            expect(texts[locale].long).toContain(fixture.configureRinse[locale]);
            expect(texts[locale].long).toMatch(exact);
            expect(exact.test(locale === "en" ? "15 mL Clinic rinse solution"
              : "15 มิลลิลิตรน้ำยาล้างของคลินิก")).toBe(false);
          }
        } else if (expected.kind === "callback") {
          for (const locale of ["en", "th"] as const) {
            const plain = Object.fromEntries((["short", "long"] as const).map(style =>
              [style, release624627.formatSig(input, style, { locale, realizationMode: "roundtrip" })]));
            for (const style of ["short", "long"] as const) for (const mode of ["short", "empty", "sentinel"] as const) {
              let count = 0;
              const callback = (context: any) => {
                count++;
                const clause = context.clause, savedClause = structuredClone(clause);
                const short = context.formatDefault("short"), long = context.formatDefault("long");
                expect(short).toBe(plain.short);
                expect(long).toBe(plain.long);
                expect(context.defaultText).toBe(plain[style]);
                expect(context.formatDefault("short")).toBe(short);
                expect(context.clause).toBe(clause);
                expect(clause).toStrictEqual(savedClause);
                return mode === "short" ? short : mode === "empty" ? "" : "Clinic-selected complete instruction.";
              };
              const options: any = { locale, realizationMode: "roundtrip",
                i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
              const savedOptions = { ...options, i18n: { ...options.i18n } };
              const value = release624627.formatSig(input, style, options);
              expect(count).toBe(1);
              expect(value).toBe(mode === "short" ? plain.short : mode === "empty" ? "" : "Clinic-selected complete instruction.");
              expect(options).toStrictEqual(savedOptions);
            }
          }
          expect(member.excludedWeekdays).toStrictEqual(["sat", "sun"]);
        } else if (expected.kind === "eye-guard") {
          const members = course.stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(4);
          expect(members.map(administration => Boolean(administration.predicate))).toStrictEqual([false, false, true, true]);
          expect(texts.en.long).toMatch(/\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu);
        } else if (expected.kind === "eye-stock") {
          expect(course.stages.flatMap(stage => stage.administrations).every(administration => !administration.predicate)).toBe(true);
          expect(texts.en.long).not.toMatch(/\b(?:unless|eye pain)\b/iu);
        }
        expect(input).toStrictEqual(before);
        expect(course).toStrictEqual(courseBefore);
      }
      if (fixture.expected.kind === "eye-guard") {
        const guarded = parsed!.items.filter(item => item.meta.canonical.clauses.some(clause => clause.clinicalAdjuncts?.condition));
        expect(guarded).toHaveLength(2);
        for (const item of guarded) {
          expect(item.meta.canonical.clauses[0].clinicalAdjuncts!.localRanges!.length).toBeGreaterThan(0);
          expect(item.meta.canonical.clauses[0].sourceProjectionVerified).toBe(false);
          expect(item.shortText).toMatch(/\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu);
        }
      }
      if (fixture.provider) {
        expect(calls.length).toBeGreaterThan(0);
        expect(calls.every(call => call.count === 2 && call.args[1] === "both")).toBe(true);
      }
    } finally {
      if (stock) {
        release624627.registerInstructionActionLocaleAdapter(stock);
        expect(release624627.getInstructionActionLocaleAdapter("en")).toStrictEqual(stock);
      }
    }
    if (parsed) expect(parsed).toStrictEqual(savedParsed);
    expect(fixture).toStrictEqual(savedFixture);
  });
});
