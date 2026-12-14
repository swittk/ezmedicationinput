import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, RouteCode, toFhirR5Dosages } from "../src";

const query = {
  orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z", timeZone: "UTC",
  durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 2
};

describe("coded indication on a primary action with an activity", () => {
  it.each([
    ["pv", "pain or fever", "pain or fever", "ปวดหรือมีไข้", 2],
    ["clinicroute", "pain or fever", "pain or fever", "ปวดหรือมีไข้", 2],
    ["pv", "pain and fever", "pain and fever", "ปวดและมีไข้", 2],
    ["pv", "fever and pain", "fever and pain", "มีไข้และปวด", 2],
    ["pv", "nausea and vomiting", "nausea and vomiting", "คลื่นไส้และอาเจียน", 2],
    ["pv", "pain or fever or nausea", "pain, fever or nausea", "ปวดหรือมีไข้หรือคลื่นไส้", 3],
    ["pv", "pain and fever or nausea", "pain and fever or nausea", "ปวดและมีไข้หรือคลื่นไส้", 3]
  ] as const)("renders %s followed by the complete indication %s once", (route, reason, english, thai, count) => {
    const source = "Insert 1 tablet " + route + " once PRN for " + reason + " after menstruation ends";
    const options = { routeMap: { clinicroute: RouteCode["Per vagina"] } };
    const before = structuredClone(options), p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view), m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.asNeeded).toBe(true);
      const action = m.syntax?.instructionGraph!.actions[0];
      const object = action?.args.find(a => a.role === "object" && a.relation === "for");
      expect(object?.text).toBe(reason);
      expect(object?.components?.filter(c => c.role === "head" && c.coding?.code)).toHaveLength(count);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Insert 1 tablet vaginally after menstruation ends once only as needed for " + english + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("สอดครั้งละ 1 เม็ด ทางช่องคลอด หลังประจำเดือนหมด ครั้งเดียว ใช้เมื่อ" + thai + ".");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 1, quantityKind: "maximum" });
      expect(input).toEqual(view);
    }
    expect(options).toEqual(before);
  });

  it("retains clinic wording and a separate instruction after the event", () => {
    const source = "Insert 1 tablet pv once PRN for pain and fever after menstruation ends; do not swallow";
    const p = parseSig(source, { symptomMap: {
      "pain and fever": { text: "pain and fever", coding: { system: "urn:clinic", code: "joint" },
        i18n: { th: "ปวดร่วมกับมีไข้" } }
    } });
    for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)),
      structuredClone(p.fhirNext)]) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("สอดครั้งละ 1 เม็ด ทางช่องคลอด หลังประจำเดือนหมด ครั้งเดียว ใช้เมื่อปวดร่วมกับมีไข้. ห้ามกลืน.");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Insert 1 tablet vaginally after menstruation ends once only as needed for pain and fever. Do not swallow.");
    }
  });
});
