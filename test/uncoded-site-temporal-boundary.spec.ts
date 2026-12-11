import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation } from "../src/types";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

describe("uncoded anatomy before an independent opaque temporal phrase", () => {
  it("keeps the selected compound anatomy and complete procedure source in separate roles", () => {
    const source = "Apply 1 g to right forearm skin after the clinic procedure BID";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].site).toMatchObject({ text: "right forearm skin",
      range: { start: source.indexOf("right"), end: source.indexOf(" after") } });
    expect(parsed.meta.canonical.clauses[0].site?.coding).toBeUndefined();
    const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    const activity = action.args.find(arg => arg.role === AdviceArgumentRole.Activity);
    expect(activity).toMatchObject({
      relation: AdviceRelation.After, text: "the clinic procedure",
      span: { start: source.indexOf("the clinic"), end: source.indexOf(" BID") }
    });
    expect(activity?.coding).toBeUndefined();
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site).toEqual({ text: "right forearm skin" });
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(rows[0].timing?.repeat?.when).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: 2, unit: "g" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        // The selected relation is localizable. Only the unknown
        // procedure nominal retains its original English wording.
        expect(text).toContain(locale === "th" ? "หลังthe clinic procedure" : "after the clinic procedure");
        expect(text.split("clinic procedure")).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([false, true])("keeps the complete caller-selected Site before a temporal boundary (coded: %j)", coded => {
    const whole = "right forearm skin after clinic procedure";
    const source = "Apply 1 g to " + whole + " BID";
    const options = { siteCodeMap: { [whole]: { text: whole,
      coding: coded ? { system: "urn:test:site", code: "complete-selected-target" } : undefined } } };
    const optionsBefore = JSON.stringify(options);
    const parsed = parseSig(source, options), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const site = projectCanonicalCourse(course).fhir[0].site;
      expect(site?.text).toBe(whole);
      if (coded) expect(site?.coding?.[0]).toMatchObject({ system: "urn:test:site", code: "complete-selected-target" });
      else expect(site?.coding).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(options)).toBe(optionsBefore);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
