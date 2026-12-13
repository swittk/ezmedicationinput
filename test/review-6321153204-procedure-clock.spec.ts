import { describe, expect, it } from "vitest";
import { AdviceRelation, EventTiming, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src/index";
import { clockChoicesCoverWording, typedClockWordingCovered } from "../src/instruction-action-locale-adapter";

function views(phrase: string, options?: ParseOptions) {
  const parsed = parseSig("Reinsert the ring " + phrase, options);
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}
function args(input: ReturnType<typeof views>[number]) {
  const row = importCanonicalCourse(input).stages[0].administrations[0];
  return row.syntax?.instructionGraph?.actions[0].args;
}

describe("Procedure objects and governed clock choices", () => {
  const before = { relation: AdviceRelation.Before, time: "12:00:00" } as const;
  const after = { relation: AdviceRelation.After, time: "17:00:00" } as const;
  it.each(["before noon or after 17:00", "after 17:00 or before noon"])(
    "uses the civil noon bound in either order for %s", phrase => {
      const bounds = phrase.startsWith("before") ? [before, after] : [after, before];
      expect(clockChoicesCoverWording(bounds, phrase)).toBe(true);
      expect(clockChoicesCoverWording(bounds, phrase + " while awake")).toBe(false);
      for (const input of views(phrase)) {
        expect(args(input)).toMatchObject([{ role: "object", text: "the ring" },
          { role: "time", text: phrase, clockAlternatives: bounds }]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Reinsert the ring " + phrase + ".");
      }
    });

  it.each(["before noon", "before noon or after 17:00", "after 17:00 or before noon"])(
    "preserves a named noon with a different configured event clock in %s", phrase => {
      for (const input of views(phrase, { eventClock: { [EventTiming.Noon]: "12:45" } })) {
        const selected = args(input);
        expect(selected).toMatchObject([{ role: "object", text: "the ring" },
          { role: "time", text: phrase.includes(" or ") ? phrase : "noon" }]);
        expect(selected?.[1].clockAlternatives).toBeUndefined();
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Reinsert the ring " + phrase + ".");
      }
    });

  it.each(["45 minutes to 1 hour", "15 minutes"])("keeps %s only on the first bound", lead => {
    const phrase = lead + " before 08:00 or after 17:00";
    for (const input of views(phrase)) {
      const selected = args(input);
      expect(selected).toMatchObject([{ role: "object", text: "the ring" }, { role: "time", text: phrase,
        clockAlternatives: [{ relation: "before", time: "08:00:00" }, after] }]);
      const limits = selected?.[1].clockAlternatives;
      if (lead === "15 minutes") expect(limits?.[0].quantity).toMatchObject({ value: 15, unit: "min" });
      else expect(limits?.[0].quantity).toBeUndefined();
      expect(limits?.[1].quantity).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Reinsert the ring " + phrase + ".");
    }
  });

  it("does not cover an independent offset with a range or an unshifted label", () => {
    const limits = [{ ...before, time: "08:00:00", quantity: { value: 15, unit: "min" } }, after];
    expect(typedClockWordingCovered(limits, "45 minutes to 1 hour before 08:00 or after 17:00", "en")).toBe(false);
    expect(typedClockWordingCovered(limits, "before 08:00 or after 17:00", "en")).toBe(false);
    expect(typedClockWordingCovered(limits, "15 minutes before 08:00 or after 17:00", "en")).toBe(true);
  });
});
