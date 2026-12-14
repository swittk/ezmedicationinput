import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

describe("guarded alternative to withholding", () => {
  const query = { orderedAt: "2026-11-01T00:00:00Z", from: "2026-11-01T00:00:00Z", timeZone: "UTC",
    durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 2 };
  it.each([
    ["งดยา หรือ โทรติดต่อคลินิก", "withhold-administration", "call"],
    ["skip this dose or call the clinic", "withhold-administration", "call"],
    ["call the clinic or skip this dose", "call", "withhold-administration"],
    ["do not take this dose or do not call the clinic", "take", "call"],
    ["do not call the clinic or do not take this dose", "call", "take"],
    ["hold or call the clinic", "hold", "call"],
    ["call the clinic or hold", "call", "hold"],
    ["skip this dose or lie down", "withhold-administration", "lie-down"],
    ["hold or notify nursing", "hold", "clinic-notify"]
  ])("keeps both actions available in %s", (tail, first, last) => {
    const options: ParseOptions = { instructionActionMap: { "notify nursing": { code: "clinic-notify",
      display: "Notify nursing", semanticClass: "procedure", procedural: false, safetyScopeTarget: true } } };
    const thai = tail.startsWith("งดยา");
    const p = parseSig(thai ? "กิน 1 เม็ด ทุกวัน ถ้าเวียนหัว" + tail : "Take 1 tablet daily. If dizzy, " + tail + ".", options);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      const members = [];
      for (const stage of importCanonicalCourse(input).stages)
        for (const member of stage.administrations) members.push(member);
      expect(members).toHaveLength(1);
      const m = members[0], graph = m.syntax!.instructionGraph!;
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.predicate).toBeUndefined();
      expect(m.conditionAllocationUnresolved).toBe(true);
      expect(m.conditionTarget?.condition).toMatchObject({ kind: "not", condition: { name: thai ? "เวียนหัว" : "dizzy" } });
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual([first, last]);
      expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
      expect(graph.connectorSpans?.map(c => c.coordination)).toEqual(["disjunction"]);
      expect(formatSig(input, "long", { ...options, locale: "en", realizationMode: "normalized" })).toContain(" or ");
      expect(formatSig(input, "long", { ...options, locale: "th", realizationMode: "normalized" })).toContain("หรือ");
      expect(() => calculateTotalUnits({ dosage: input, ...query, evaluateCondition: () => false }))
        .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      expect(calculateTotalUnits({ dosage: input, ...query, evaluateCondition: () => true }).totalUnits).toBe(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["hold and call the clinic", "call the clinic and hold", "do not take this dose or lie down"])(
    "keeps a required hold in %s", tail => {
      const p = parseSig("Take 1 tablet daily. If dizzy, " + tail + ".");
      for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view)), m = importCanonicalCourse(input).stages[0].administrations[0];
        expect(m.predicate).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
        expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual([]);
        expect(calculateTotalUnits({ dosage: input, ...query, evaluateCondition: () => false }).totalUnits).toBe(0);
      }
    });
});

describe("selected alternative around a guarded action", () => {
  it.each([
    ["If dizzy, call the clinic or do not take this dose", "If dizzy, call the clinic or do not take this dose", "หรือ ห้าม"],
    ["Hold or call the clinic if dizzy", "Hold if dizzy or call the clinic if dizzy", "หรือ โทร"],
    ["Call the clinic or hold if dizzy", "Call the clinic if dizzy or hold if dizzy", "หรือ งด"],
    ["Call the clinic or lie down if dizzy", "Call the clinic if dizzy or lie down if dizzy", "หรือ นอน"]
  ])("retains the selected connective for %s", (source, en, th) => {
    const p = parseSig("Take 1 tablet daily. " + source + ".");
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const x = JSON.parse(JSON.stringify(view));
      expect(formatSig(x, "long", { locale: "en", realizationMode: "normalized" })).toContain(en + ".");
      expect(formatSig(x, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    }
  });
});
