import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

function views(source: string) {
  const parsed = parseSig(source, { locale: "en" });
  return [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext].map(value => {
    const input = JSON.parse(JSON.stringify(value));
    const before = JSON.stringify(input);
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const actions = member.syntax?.instructionGraph?.actions ?? [];
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(JSON.stringify(input)).toBe(before);
    return { member, actions, en, th };
  });
}

describe("clinical container wording on selected actions", () => {
  it("retains the selected bottle on an affirmative direct object", () => {
    for (const { actions, en, th } of views("Touch the bottle.")) {
      expect(actions[0].args).toMatchObject([{ role: "container", conceptId: "bottle" }]);
      expect(en).toBe("Touch the bottle.");
      expect(th).toContain("สัมผัสขวด");
    }
  });
  it("keeps the distinct direct object and the selected recipient", () => {
    for (const { actions, en } of views("Give the bottle to the patient.")) {
      expect(actions[0].args).toMatchObject([
        { role: "container", conceptId: "bottle" }, { role: "object", relation: "to", text: "the patient" }
      ]);
      expect(en).toBe("Give the bottle to the patient.");
    }
  });
  it("keeps the object governed by the measured transfer", () => {
    for (const { actions, en } of views("Pour 5 mL into the bottle.")) {
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "container", relation: "into" }));
      expect(en).toMatch(/^Pour 5 mL into (the )?bottle\.$/);
    }
  });
  it("retains the last container under three coordinated prohibitions", () => {
    for (const { actions, en, th } of views("Do not rinse the left eye or wash the face or touch the bottle.")) {
      expect(actions.map(action => action.polarity)).toEqual(["negate", "negate", "negate"]);
      expect(en).toMatch(/do not rinse the left eye.*do not wash the face.*do not touch the bottle/i);
      expect(th).toContain("ห้ามสัมผัสขวด");
    }
  });
  it("keeps the bottle separate from the vial even when the second head has a stock prohibition code", () => {
    for (const { member, actions, en } of views("Do not touch the bottle or shake the vial.")) {
      expect(actions.map(action => action.args[0].text)).toEqual(["the bottle", "the vial"]);
      expect(actions.map(action => action.polarity)).toEqual(["negate", "negate"]);
      expect(member.additionalInstructions?.some(row => row.coding?.some(coding => coding.code === "PSA"))).toBe(true);
      expect(en).toMatch(/do not touch the bottle.*do not shake the vial/i);
    }
  });
  it("includes the known translated noun beside each negative head", () => {
    for (const { en, th } of views("Do not touch the bottle or shake the bottle.")) {
      expect(en).toMatch(/do not touch the bottle.*do not shake (the )?bottle/i);
      expect(th).toContain("ห้ามสัมผัสขวด");
      expect(th).toContain("ห้ามเขย่าขวด");
    }
  });
});
