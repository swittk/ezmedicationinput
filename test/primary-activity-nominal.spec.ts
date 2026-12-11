import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, RouteCode, toFhirR5Dosages } from "../src";

const query = {
  orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z", timeZone: "UTC",
  durationValue: 1, durationUnit: "d" as const, limit: 2
};

describe("primary amount, route and count before an activity", () => {
  it.each([
    ["Insert 1 tab pv once after menstruation ends", false],
    ["Insert 1 tablet clinicroute once as needed after menstruation ends", true],
    ["สอดยา 1 เม็ด ทางช่องคลอด ครั้งเดียว หลังประจำเดือนหมด", false],
    ["สอดยา 1 เม็ด ทางช่องคลอด ครั้งเดียว เมื่อจำเป็น หลังประจำเดือนหมด", true]
  ] as const)("keeps the one-time occurrence undated in %s", (source, prn) => {
    const options = { routeMap: { clinicroute: RouteCode["Per vagina"] } };
    const before = structuredClone(options), p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeFalsy();
    expect(p.meta.canonical.clauses[0].route?.code).toBe(RouteCode["Per vagina"]);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.count).toBe(1);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(!!member.asNeeded).toBe(prn);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 1, quantityKind: "maximum" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Insert 1 tablet vaginally after menstruation ends once only" + (prn ? " as needed." : "."));
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toMatch(/^สอดครั้งละ 1 เม็ด ทางช่องคลอด หลังประจำเดือนหมด ครั้งเดียว/);
      expect(thai.match(/เมื่อจำเป็น/g) ?? []).toHaveLength(prn ? 1 : 0);
      expect(input).toEqual(view);
    }
    expect(options).toEqual(before);
  });

  it.each(["pain", "Zorbix"])("preserves the selected reason %s exactly once", reason => {
    const p = parseSig("Insert 1 tablet pv once PRN for " + reason + " after menstruation ends");
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Insert 1 tablet vaginally after menstruation ends once only as needed for " + reason + ".");
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it("keeps an independently authored qualifier outside the route and count", () => {
    const p = parseSig("Insert 1 tablet pv Zorbix once after menstruation ends");
    const args = p.meta.canonical.clauses[0].instructionGraph?.actions[0].args;
    expect(args?.some(arg => arg.role === "object" && arg.text.includes("Zorbix"))).toBe(true);
    expect(formatSig(p.fhirNext, "long", { locale: "en", realizationMode: "normalized" })).toContain("Zorbix");
  });
});
