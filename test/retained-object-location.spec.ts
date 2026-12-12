import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig
} from "../src";

const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4
};

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("Local position and duration on a retained object", () => {
  it("keeps the applicator destination separate from the posture in all three views", () => {
    const parsed = parseSig("insert applicator into rectum and squeeze contents, keep lying on left side 30 minutes",
      { locale: undefined });
    for (const dosage of views(parsed)) {
      const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: "37161004" }));
      expect(member.target?.coding).toContainEqual(expect.objectContaining({ code: "34402009" }));
      expect(member.method?.coding).toContainEqual(expect.objectContaining({ code: "738993004" }));
      expect(member.amounts ?? []).toEqual([]);
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["insert", "squeeze", "keep"]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "site", relation: "into", text: "rectum" }));
      expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "material", text: "contents" }));
      expect(actions[2].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "object", text: "lying" }),
        expect.objectContaining({ role: "site", relation: "on", text: "left side" }),
        expect.objectContaining({ role: "duration", quantity: expect.objectContaining({ value: 30, unit: "min" }) })
      ]));
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/insert applicator into (the )?rectum.*squeeze contents.*keep lying on left side for 30 minutes/i);
      expect(en.match(/left side/gi)).toHaveLength(1);
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ทวารหนัก");
      expect(th.match(/left side|ด้านซ้าย/g)).toHaveLength(1);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, durationUnit: FhirPeriodUnit.Day, durationValue: 7 }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it("keeps a retained location off adjacent tablets in either order", () => {
    for (const source of [
      "Keep lying on left side 30 minutes, then take 1 tablet daily.",
      "Take 1 tablet daily. Keep lying on left side 30 minutes."
    ]) {
      for (const dosage of views(parseSig(source))) {
        const [member] = importCanonicalCourse(dosage).stages[0].administrations;
        expect(member.target).toBeUndefined();
        expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/keep lying on left side for 30 minutes/i);
        expect(nextDueDoses(dosage, query)).toHaveLength(4);
        expect(calculateTotalUnits({ dosage, ...query, durationUnit: FhirPeriodUnit.Day, durationValue: 7 }))
          .toMatchObject({ totalUnits: 7, quantityKind: "scheduled" });
      }
    }
  });

  it("preserves the negative and distinguishes actual time complements", () => {
    for (const dosage of views(parseSig("Do not keep lying on left side for 30 minutes"))) {
      const [member] = importCanonicalCourse(dosage).stages[0].administrations;
      expect(member.target).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({ polarity: "negate" });
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/^Do not keep lying on left side for 30 minutes/);
    }
    for (const [source, text] of [
      ["Keep the bottle on Monday for 5 minutes.", "Monday"],
      ["Keep the bottle at 08:00 for 5 minutes.", "08:00"]
    ]) {
      for (const dosage of views(parseSig(source))) {
        const [member] = importCanonicalCourse(dosage).stages[0].administrations;
        expect(member.target).toBeUndefined();
        expect(member.syntax?.instructionGraph?.actions[0].args)
          .toContainEqual(expect.objectContaining({ role: "time", text }));
      }
    }
  });

  it("respects a registered complete object with its own translations", () => {
    const parsed = parseSig("Keep lying on left side 30 minutes", { instructionConceptMap: {
      "lying on left side": { code: "clinic-posture", role: AdviceArgumentRole.Object, display: "left lateral position",
        i18n: { en: "left lateral position", th: "ท่านอนตะแคงซ้าย" } }
    } });
    for (const dosage of views(parsed)) {
      const [member] = importCanonicalCourse(dosage).stages[0].administrations;
      expect(member.target).toBeUndefined();
      const action = member.syntax!.instructionGraph!.actions[0];
      expect(action.relation).toBeUndefined();
      expect(action.args).toContainEqual(
        expect.objectContaining({ role: "object", conceptId: "clinic-posture", text: "lying on left side" }));
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("ท่านอนตะแคงซ้าย");
    }
  });
});
