import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, parseSig, parseSigAsync, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet if ", "no nausea", "nausea"],
  ["Take 1 tablet if ", "no improvement", "improvement"],
  ["Take 1 tablet if ", "not improved", "improved"],
  ["Take 1 tablet when ", "no relief", "relief"],
  ["กิน 1 เม็ด ถ้า", "ไม่มีอาการคลื่นไส้", "อาการคลื่นไส้"]
])("retains the selected negation on its own PRN reason in %s%s", (lead, reason, operand) => {
  const source = lead + reason, p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const v of views(p)) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    const item = row.syntax?.prn?.reasons?.[0];
    expect(item?.text).toBe(reason);
    expect(item?.coding).toBeUndefined();
    expect(item?.predicate).toMatchObject({ operator: "not", text: reason,
      span: { start: lead.length, end: source.length }, operands: [
        { role: "condition", text: operand, span: { start: source.lastIndexOf(operand), end: source.length } }
      ] });
    expect(row.asNeeded).toBe(true);
    expect(row.predicate).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toBeUndefined();
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Take 1 tablet orally as needed if " + reason + ".");
    expect(nextDueDoses(v, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: v })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["you have no nausea", "there is no relief", "there are no side effects", "pain does not improve", "pain is not relieved",
  "pain is not present"])("keeps the entire negative predicate and does not code its positive finding alone for %s", reason => {
  const source = "Take 1 tablet every 6 hours if " + reason;
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const v of views(p)) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    expect(row.syntax?.prn?.reasons).toHaveLength(1);
    expect(row.syntax?.prn?.reasons?.[0]).toMatchObject({ text: reason });
    expect(row.syntax?.prn?.reasons?.[0].coding).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toBeUndefined();
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(28);
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain(reason + ".");
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(reason);
    expect(hasUntranslatedText(v, "th")).toBe(true);
  }
});

it("keeps the negation on its own alternative and preserves the positive second reason", () => {
  for (const v of views(parseSig("Take 1 tablet if no nausea or headache"))) {
    const reasons = importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons;
    expect(reasons?.map(r => r.text)).toEqual(["no nausea", "headache"]);
    expect(reasons?.[0].predicate).toMatchObject({ operator: "not", operands: [{ text: "nausea" }] });
    expect(reasons?.[0].coding).toBeUndefined();
    expect(reasons?.[1].coding?.code).toBeDefined();
    expect(reasons?.[1].predicate).toBeUndefined();
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("as needed if no nausea or for headache");
  }
});

it.each(["no Koryl", "pain is not present"])("uses a complete caller-selected negative indication in sync and async resolution for %s", async reason => {
  const source = "Take 1 tablet every 6 hours if " + reason;
  const definition = { text: reason, coding: { system: "urn:clinic", code: "absence" }, i18n: { th: "ไม่มีอาการตามที่ระบุ" } };
  const options = { prnReasonMap: { [reason]: definition } };
  for (const parsed of [parseSig(source, options), await parseSigAsync(source, options)]) {
    for (const v of views(parsed)) {
      const reason = importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons?.[0];
      expect(reason?.coding).toMatchObject(definition.coding);
      expect(reason?.text).toBe(definition.text);
      expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(definition.i18n.th);
      expect(hasUntranslatedText(v, "th")).toBe(false);
      expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(28);
    }
  }
});

it("preserves a separate negative command and the independently selected indication", () => {
  for (const v of views(parseSig("Take 1 tablet if nausea. Do not drive"))) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    expect(row.syntax?.prn?.reason?.text).toBe("nausea");
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Take 1 tablet orally as needed for nausea. Do not drive.");
  }
});
