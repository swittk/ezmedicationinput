import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, parseSigAsync, projectCanonicalCourse, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

const query = {
  orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z", timeZone: "UTC",
  durationValue: 1, durationUnit: "d" as const, limit: 3
};

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

describe("conjunctive indications on a single PRN administration", () => {
  it.each([
    ["Take 1 tablet PRN for pain and fever", "pain and fever"],
    ["Take 1 tablet if pain and fever", "pain and fever"],
    ["กิน 1 เม็ด เมื่อปวดและมีไข้", "ปวดและมีไข้"]
  ])("keeps the complete joint indication without borrowing a single symptom code in %s", (source, reason) => {
    const sign = parseClauseSign(source), prn = sign.synsem.valence.prn!;
    expect(prn.reasons?.map(item => item.text)).toEqual([reason]);
    expect(prn.reasons?.[0].conjuncts?.map(item =>
      source.slice(item.range!.start, item.range!.end))).toEqual(reason === "pain and fever" ? ["pain", "fever"] : ["ปวด", "มีไข้"]);
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of views(p)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].asNeeded).toBe(true);
      const indications = projectCanonicalCourse(course).fhirNext.step[0].component[0].asNeededFor!;
      expect(indications.map(i => i.text)).toEqual([reason]);
      expect(indications[0].coding ?? []).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("as needed for pain and fever");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เมื่อปวดและมีไข้");
      expect(input).toEqual(before);
    }
  });

  it.each([
    ["pain or fever", ["pain", "fever"]],
    ["pain, fever", ["pain", "fever"]],
    ["pain/fever", ["pain", "fever"]],
    ["pain and fever or nausea", ["pain and fever", "nausea"]],
    ["fever or pain and nausea", ["fever", "pain and nausea"]],
    ["pain, fever, and nausea", ["pain, fever, and nausea"]],
    ["pain, fever and nausea", ["pain, fever and nausea"]]
  ] as const)("preserves the authored grouping of %s independently of dose timing", (tail, expected) => {
    const p = parseSig("Take 1 tablet every 6 hours as needed for " + tail);
    for (const input of views(p)) {
      const course = importCanonicalCourse(input);
      const reasons = projectCanonicalCourse(course).fhirNext.step[0].component[0].asNeededFor!;
      expect(reasons.map(r => r.text)).toEqual(expected);
      expect(nextDueDoses(input, query).map(t => t.slice(11, 16))).toEqual(["01:00", "07:00", "13:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 4, quantityKind: "maximum" });
    }
  });

  it("selects the registered combined symptom before considering individual findings", () => {
    const p = parseSig("Take 1 tablet PRN for nausea and vomiting");
    expect(p.fhir[0].asNeededFor).toMatchObject([{ text: "nausea and vomiting", coding: [{ code: "16932000" }] }]);
  });

  it("uses separate clinic terms for translation without borrowing their codes", () => {
    const p = parseSig("Take 1 tablet PRN for pain and zorbix", { symptomMap: {
      zorbix: { text: "zorbix", coding: { system: "urn:clinic", code: "z1" }, i18n: { th: "ซอร์บิกซ์" } }
    } });
    for (const input of views(p)) {
      const reasons = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor!;
      expect(reasons.map(r => r.text)).toEqual(["pain and zorbix"]);
      expect(reasons[0].coding ?? []).toEqual([]);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ปวดและซอร์บิกซ์");
    }
  });

  it("preserves an unknown member and accepts a clinic's complete indication", async () => {
    const source = "Take 1 tablet PRN for pain and Zorbix";
    const raw = parseSig(source);
    expect(raw.fhir[0].asNeededFor?.map(r => r.text)).toEqual(["pain and Zorbix"]);
    const calls: string[] = [];
    const p = await parseSigAsync(source, { prnReasonResolvers: [async request => {
      calls.push(request.text);
      if (request.text === "pain and Zorbix") return {
        coding: { system: "urn:clinic:reason", code: "joint" }, i18n: { th: "ปวดร่วมกับซอร์บิกซ์" }
      };
    }] });
    expect(calls).toEqual(["pain and Zorbix"]);
    for (const input of views(p)) {
      const reasons = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor;
      expect(reasons).toMatchObject([{ coding: [{ system: "urn:clinic:reason", code: "joint" }] }]);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ปวดร่วมกับซอร์บิกซ์");
    }
  });
});
