import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, parseSig, parseSigAsync, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet every 6 hours if ", "no nausea and no vomiting", [["no nausea", "nausea"], ["no vomiting", "vomiting"]]],
  ["Take 1 tablet every 6 hours if ", "pain and no vomiting", [["pain", ""], ["no vomiting", "vomiting"]]],
  ["Take 1 tablet every 6 hours when ", "no nausea and there is pain", [["no nausea", "nausea"], ["there is pain", ""]]],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "ไม่มีอาการคลื่นไส้และไม่มีอาเจียน", [["ไม่มีอาการคลื่นไส้", "อาการคลื่นไส้"], ["ไม่มีอาเจียน", "อาเจียน"]]]
] as const)("retains each selected negative member of the joint indication in %s%s", (lead, reason, members) => {
  const source = lead + reason, p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const v of views(p)) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    const item = row.syntax?.prn?.reasons?.[0];
    expect(row.syntax?.prn?.reasons).toHaveLength(1);
    expect(item?.text).toBe(reason);
    expect(item?.coding).toBeUndefined();
    expect(item?.conjunction).toMatchObject({ operator: "all", text: reason,
      span: { start: lead.length, end: source.length } });
    expect(item?.conjunction?.operands).toHaveLength(members.length);
    for (let i = 0; i < members.length; i++) {
      const [text, operand] = members[i], start = source.indexOf(text, lead.length);
      const node = item?.conjunction?.operands[i];
      expect(node).toMatchObject({ text, span: { start, end: start + text.length } });
      if (operand) expect(node).toMatchObject({ operator: "not", operands: [
        { role: "condition", text: operand, span: { start: source.indexOf(operand, start), end: start + text.length } }
      ] });
      else expect(node).toMatchObject({ role: "condition" });
    }
    expect(row.asNeeded).toBe(true);
    expect(row.predicate).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toBeUndefined();
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("as needed if " + reason);
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(reason);
    expect(hasUntranslatedText(v, lead.startsWith("Take") ? "th" : "en")).toBe(true);
    expect(nextDueDoses(v, query).map(time => time.slice(11, 16))).toEqual(["00:00", "06:00", "12:00", "18:00"]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({ totalUnits: 28, quantityKind: "maximum" });
  }
});

it.each([false, true])("retains the negative conjunction inside the authored alternative with reversed order %s", reverse => {
  const joint = "no nausea and no vomiting";
  const reason = reverse ? "headache or " + joint : joint + " or headache";
  const source = "Take 1 tablet every 6 hours if " + reason;
  for (const v of views(parseSig(source))) {
    const reasons = importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons;
    expect(reasons?.map(r => r.text)).toEqual(reverse ? ["headache", joint] : [joint, "headache"]);
    expect(reasons?.[reverse ? 1 : 0].conjunction).toMatchObject({
      operator: "all", text: joint, operands: [
        { operator: "not", text: "no nausea", operands: [{ text: "nausea" }] },
        { operator: "not", text: "no vomiting", operands: [{ text: "vomiting" }] }
      ]
    });
    expect(reasons?.[reverse ? 1 : 0].coding).toBeUndefined();
    expect(reasons?.[reverse ? 0 : 1].coding?.code).toBeDefined();
    expect(reasons?.[reverse ? 0 : 1].conjunction).toBeUndefined();
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("if " + joint);
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(28);
  }
});

it.each(["map", "selection"] as const)("keeps a complete clinic definition of the negative joint indication from a %s", async provider => {
  const text = "no nausea and no vomiting", source = "Take 1 tablet every 6 hours if " + text;
  const resolution = { text, coding: { system: "urn:clinic", code: "absence" }, i18n: { th: "ไม่มีคลื่นไส้และไม่มีอาเจียน" } };
  const options = provider === "map" ? { prnReasonMap: { [text]: resolution } } : { prnReasonSelections: { text, resolution } };
  for (const p of [parseSig(source, options), await parseSigAsync(source, options)]) for (const v of views(p)) {
    const reason = importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons?.[0];
    expect(reason?.text).toBe(text);
    expect(reason?.coding).toMatchObject(resolution.coding);
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(resolution.i18n.th);
    expect(hasUntranslatedText(v, "th")).toBe(false);
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(28);
  }
});
