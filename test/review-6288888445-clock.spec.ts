import { describe, expect, it } from "vitest";

import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

import { lexInput as q589LexInput } from "../src/lexer/lex";

const q589Views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];

const q589Query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2, eventClock: { CM: "08:00" } };

import { getMedicationLexerLocalePack as pack628888, registerMedicationLexerLocalePack as register628888 } from "../src/index";

describe("FULL6288888445 registered clock and script boundaries", () => {
  it("I09 keeps both clocks and source spans across a slash touching a multiword suffix", () => {
    const previous = pack628888("en")!;
    register628888({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours", "local"]],
      apply(tokens, input) {
        const base = previous.apply(tokens, input);
        return base.map((token, index) => {
          const hour = base[index - 1], end = base[index + 1];
          if (hour?.kind !== "NUMBER" || token.lower !== "hours" || end?.lower !== "local") return token;
          expect(input.slice(hour.sourceStart, end.sourceEnd)).toBe(hour.original + " hours local");
          return { ...token, clockSuffixLength: 2 };
        });
      }
    });
    try {
      for (const slash of ["/", "/ ", " /", " / "]) {
        const source = "Take 1 tablet at 8 hours local" + slash + "20 hours local";
        const tokens = q589LexInput(source, { locale: "en" });
        const left = source.indexOf("8"), right = source.indexOf("20"), divider = source.indexOf("/");
        expect(tokens.filter(t => t.sourceStart >= left).map(t => [
          t.original, t.sourceStart, t.sourceEnd, source.slice(t.sourceStart, t.sourceEnd)
        ])).toEqual([
          ["8", left, left + 1, "8"], ["hours", left + 2, left + 7, "hours"],
          ["local", left + 8, left + 13, "local"], ["/", divider, divider + 1, "/"],
          ["20", right, right + 2, "20"], ["hours", right + 3, right + 8, "hours"],
          ["local", right + 9, right + 14, "local"]
        ]);
        expect(tokens.filter(t => t.lower === "hours").map(t => t.clockSuffixLength)).toEqual([2, 2]);
        const parsed = parseSig(source, { locale: "en" });
        expect(parsed.input).toBe(source);
        for (const input of q589Views(parsed)) {
          const saved = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
          expect(nextDueDoses(input, { ...q589Query, limit: 4 })).toEqual([
            "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
            "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...q589Query, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 4, unit: "tab" });
          expect(input).toStrictEqual(saved);
        }
      }
      const fraction = parseSig("Take 1/2 tablet at 20 hours local", { locale: "en" });
      for (const input of q589Views(fraction)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
        expect(member.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      }
      const incomplete = q589LexInput("Take 1 tablet at 8 hours other/20 hours local", { locale: "en" });
      expect(incomplete.map(t => t.original)).toContain("other/20");
    } finally {
      register628888(previous);
    }
  });
});
