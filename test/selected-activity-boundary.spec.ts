import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("selected Activity boundary", () => {
  const application = "Apply a thin layer to the perineal wound twice daily";
  it.each([
    [" after cleaning, consult a doctor.", "apply", "schedule", "after", "cleaning"],
    [". After cleaning, consult a doctor.", "consult", "instruction", "after", "cleaning"],
    [". Before cleaning, consult a doctor.", "consult", "instruction", "before", "cleaning"],
    [". After cleaning the wound, consult a doctor.", "consult", "instruction", "after", "cleaning the wound"],
    [" after cleaning the wound. Consult a doctor.", "apply", "instruction", "after", "cleaning the wound"]
  ])("keeps the exact Event owner across %s", (tail, lemma, representation, relation, text) => {
    const source = application + tail;
    const synsem = parseClauseSign(source)!.synsem;
    const events = synsem.cont.eventSelections!;
    expect(events).toHaveLength(1);
    const owner = synsem.valence.instructionActions!.find(frame => frame.predicate.lemma === lemma)!;
    expect(events[0].owner).toBe(owner);
    expect(events[0].representation).toBe(representation);
    const argument = owner.args.find(arg => arg.role === "activity")!;
    expect(argument).toMatchObject({ relation, text });
    expect(source.slice(argument.span!.start, argument.span!.end)).toBe(text);
    if (representation === "schedule") expect(events[0].timing!.arguments[0]).toBe(argument);
    if (text === "cleaning the wound") {
      expect(argument.components).toMatchObject([{ role: "head", text: "cleaning" }, { role: "qualifier", text: "wound" }]);
      expect(argument.coding).toBeUndefined();
    }
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member.target?.text).toBe("perineal wound");
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en.split(text)).toHaveLength(2);
      expect(en.indexOf(text) > en.indexOf("consult a doctor")).toBe(lemma === "consult");
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("ปรึกษาแพทย์")).toHaveLength(2);
      expect(th.split("แผลฝีเย็บ")).toHaveLength(2);
    }
  });

  it("keeps the complete selected object with cleaning and the course with the measured application", () => {
    const source = "Apply 1 g BID after cleaning the wound for 7 days";
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: "activity", text: "cleaning the wound", relation: "after"
      }));
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 14, unit: "g" });
    }
  });
});
