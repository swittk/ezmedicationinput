import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const epoch = "2027-01-04T00:00:00Z";
const q = { orderedAt: epoch, from: epoch, timeZone: "UTC", durationValue: 2,
  durationUnit: FhirPeriodUnit.Day, limit: 4,
  frequencyDefaults: { byCode: { QD: ["07:45"] }, byFrequency: { "freq:1/d": ["07:45"] } } };
const eye = "หยอดตา 2 หยด ทั้งสองข้าง วันละครั้ง";
const ear = "หยอดหู 2 หยด ทั้งสองข้าง วันละครั้ง";
const left = "หยอดตาซ้าย 1 หยด ตอนเช้า";
const tablet = "กิน 3 เม็ด เวลา 20:00";
function wire(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(v => structuredClone(v));
}
function cold(source: string) {
  const parsed = parseSig(source, { locale: "th" });
  return [parsed, ...(["en", "th"] as const).map(locale =>
    parseSig(formatSig(parsed.fhirNext, "long", {locale, realizationMode: "normalized"}), {locale}))].flatMap(wire);
}

it.each([[ear, 8, ["both ears"]], [left + ". " + eye, 10, ["left eye", "both eyes"]],
  [eye + ". " + left, 10, ["both eyes", "left eye"]]] as const)(
  "retains anatomically paired quantity through source and both generated languages: %s", (source, count, targets) => {
    for (const dosage of cold(source)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      expect(rows.map(a => a.target?.text)).toEqual(targets);
      const pair = rows.find(a => a.targetCount === 2);
      expect(pair).toMatchObject({ doseAllocation: "per-target", amounts: [{ quantity: { value: 2, unit: "drop" } }] });
      expect(calculateTotalUnits({ ...q, dosage })).toMatchObject({ totalUnits: count, unit: "drop" });
    }
  });

it("keeps the separately measured oral evening dose after both ocular administrations", () => {
  for (const dosage of cold(left + ". " + eye + ". " + tablet)) {
    const due = nextDueDosesDetailed(dosage, q).slice(0, 3);
    expect(due.map(d => [d.time.slice(11, 16), d.administration.amounts?.[0].quantity?.value,
      d.administration.targetCount])).toEqual([["07:45", 2, 2], ["08:00", 1, undefined], ["20:00", 3, undefined]]);
    expect(() => calculateTotalUnits({ ...q, dosage })).toThrow(expect.objectContaining({code: "incompatible-dose-units"}));
  }
});

it("does not multiply a provider's unpaired anatomy or medicate a signed instruction", () => {
  const custom = parseSig(eye, {locale: "th", siteCodeMap: {"ตา": { text: "local optic field",
    coding: { system: "urn:clinic", code: "single-field" } }}});
  for (const dosage of wire(custom)) {
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(member.target?.coding?.[0].code).toBe("single-field");
    expect(member.targetCount).toBeUndefined();
    expect(calculateTotalUnits({...q, dosage})).toMatchObject({totalUnits: 4, unit: "drop"});
  }
  for (const dosage of cold("ห้าม" + eye + ". " + tablet))
    expect(calculateTotalUnits({ ...q, dosage })).toMatchObject({totalUnits: 6, unit: "tab"});
  for (const dosage of wire(parseSig(left + " หรือ" + eye, {locale: "th"})))
    expect(() => calculateTotalUnits({...q, dosage})).toThrow(expect.objectContaining({code: "alternative-choice-required"}));
});
