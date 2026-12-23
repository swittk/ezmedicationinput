import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: "d" as const, limit: 2 };
function wires(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)];
}
function coldForms(source: string) {
  const p = parseSig(source), labels = new Set<string>();
  for (const raw of wires(p)) for (const locale of ["en", "th"] as const)
    labels.add(formatSig(structuredClone(raw), "long", { locale, realizationMode: "normalized" }));
  return [p, ...Array.from(labels, text => parseSig(text))];
}
it.each([
  ["หยอดวันละหยด", "Instill", "drop"], ["กินวันละเม็ด", "Take", "tab"], ["กินวันละแคปซูล", "Take", "cap"]
])("keeps the overt method with its own distributive count and period: %s", (text, method, unit) => {
  for (const p of coldForms(text)) for (const wire of wires(p)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(a => a.amounts?.map(v => [a.syntax?.method?.display ?? a.method?.text ?? a.method?.coding?.[0]?.code, v.quantity.value,v.quantity.unit]) ?? []))
      .toEqual([[method, 1, unit]]);
    expect(calculateTotalUnits({...query, dosage: wire}).totalUnits).toBe(2);
  }
});
it.each(["ไม่ต้องหยอดวันละหยด", "ห้ามหยอดวันละหยด", "ไม่ต้องกินวันละแคปซูล", "งดให้ยาหยอดตา วันละหยด"])(
  "keeps the complete counted instruction under its own prohibition: %s", signed => {
  const positive = "กิน 2 เม็ด ตอนเที่ยง";
  for (const source of [signed, signed + ". " + positive, positive + ". " + signed]) {
    for (const p of coldForms(source)) for (const wire of wires(p)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
      const warning = rows.flatMap(a => a.syntax?.instructionGraph?.actions ?? [])
        .find(a => a.polarity === "negate");
      expect(warning?.args.find(a => a.role === "amount")?.quantity).toMatchObject({value: 1});
      expect(warning?.args.find(a => a.role === "time")?.normalized).toBe("QD");
      expect(rows.flatMap(a => a.amounts?.map(v => [v.quantity.value,v.quantity.unit]) ?? []))
        .toEqual(source === signed ? [] : [[2,"tab"]]);
      expect(nextDueDoses(wire, query).map(t => t.slice(11,16))).toEqual(source === signed ? [] : ["12:00","12:00"]);
      if (source !== signed) expect(calculateTotalUnits({...query, dosage: wire}).totalUnits).toBe(4);
    }
  }
});
it("does not drop a separate affirmative counted administration after a noon tablet", () => {
  for (const p of coldForms("กิน 2 เม็ด ตอนเที่ยง. กินวันละเม็ด")) for (const wire of wires(p))
    expect(calculateTotalUnits({...query, dosage: wire}).totalUnits).toBe(6);
});
