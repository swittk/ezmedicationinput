import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, calculateTotalUnits, evaluateMedicationCondition,
  formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};
import * as review628220 from "../src";
import { lexInput as lex628220 } from "../src/lexer/lex";
import { actionMatchAt as action628220 } from "../src/instruction-action-parser";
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

  it("I11 recognizes a registered left clock suffix across a slash and protects dose fractions", () => {
    const previous = review628220.getMedicationLexerLocalePack("en")!;
    review628220.registerMedicationLexerLocalePack({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source) {
        const base = previous.apply(tokens, source);
        return base.map((token, index) => token.lower === "hours-local" && base[index - 1]?.kind === "NUMBER"
          ? { ...token, clockSuffixLength: 1 } : token);
      }
    });
    try {
      for (const [source, amount, clocks] of [
        ["Take 1 tablet at 8 hours-local/20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at 8 hours-local / 20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1/2 tablet at 20 hours-local", 0.5, ["20:00:00"]]
      ] as const) {
        for (const input of views(parseSig(source, { locale: "en" }))) {
          const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
          expect(nextDueDoses(input, query)).toEqual([1, 2, 3, 4].flatMap(day =>
            clocks.map(clock => "2027-01-0" + day + "T" + clock + "+00:00")).slice(0, 4));
          expect(input).toStrictEqual(before);
        }
      }
    } finally { review628220.registerMedicationLexerLocalePack(previous); }
  });

  it("B02 ranks canonical stock before a later configured action while retaining licensing fallback", () => {
    const authored = { code: "local-measure", display: "Measure", argumentParser: "amount-duration" as const };
    const canonical = { code: "local-take", display: "Use", acceptsAmount: true };
    const tokens = lex628220("กิน 1 tablet", { locale: "th" }), original = structuredClone(tokens);
    expect(tokens[0]).toMatchObject({ original: "กิน", canonical: "take" });
    for (const [instructionActionMap, code] of [
      [{ "กิน": authored }, "take"],
      [{ "กิน": authored, take: canonical }, "local-take"],
      [{ take: canonical, "กิน": authored }, "local-take"]
    ] as const) {
      const before = structuredClone(instructionActionMap);
      expect(action628220(tokens, 0, { locale: "th", instructionActionMap })?.definition.code).toBe(code);
      expect(instructionActionMap).toStrictEqual(before);
    }
    const embedded = lex628220("patient กิน 1 tablet", { locale: "th" });
    expect(action628220(embedded, 1, { locale: "th",
      instructionActionMap: { take: { ...canonical, directiveOnlyAliases: ["take"] }, "กิน": authored }
    })?.definition.code).toBe("local-measure");
    expect(tokens).toStrictEqual(original);
  });

});
