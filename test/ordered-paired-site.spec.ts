import { expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type FhirDosage, type FhirR6DosageInstruction
} from "../src";
import { DOSAGE_DOSE_ALLOCATION_EXTENSION_URL } from "../src/fhir";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 6 };
const thai = { locale: "th", realizationMode: "normalized" } as const;

it("keeps a newly stated target with its own instilled quantity when the route is implicit", () => {
  for (const [source, following, text, amount, total] of [
    ["Instill 1 drop in the left eye now, repeat 2 drops in both eyes every 8 hours",
      "both eyes", "ตาข้างละ", 2, 45],
    ["Instill 1 drop into the right eye now, repeat 1 drop into each eye every 8 hours",
      "both eyes", "ตาข้างละ", 1, 23],
    ["Instill 1 drop into the right ear now, repeat 2 drops into each ear every 8 hours",
      "both ears", "หูข้างละ", 2, 45]
  ] as const) {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const [first, second] = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
      expect(first.amounts?.[0].quantity?.value).toBe(1);
      expect(second).toMatchObject({ target: { text: following }, targetCount: 2, doseAllocation: "per-target" });
      expect(second.amounts?.[0].quantity?.value).toBe(amount);
      expect(formatSig(input, "long", thai)).toContain("จากนั้นหยอด" + text + " " + amount + " หยด ทุก 8 ชั่วโมง");
      expect(formatSig(input, "long", { ...thai, pairedSiteWording: "both" }))
        .toContain("หยอด" + text + " " + amount + " หยด ให้ครบทั้งสองข้าง");
      expect(nextDueDoses(input, query).slice(0, 2))
        .toEqual(["2027-01-01T00:00:00+00:00", "2027-01-01T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: total });
      expect(input).toStrictEqual(before);
    }
  }
});

it("distinguishes independently supplied per-target and total amounts in the absence of a route", () => {
  for (const allocation of ["per-target", "total"]) {
    const site = { text: "both eyes" };
    const base = {
      method: { text: "Instill" }, timing: { repeat: { frequency: 1, period: 8, periodUnit: FhirPeriodUnit.Hour } },
      doseAndRate: [{ doseQuantity: { value: 2, unit: "drop" } }],
      modifierExtension: [{ url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: allocation }]
    };
    const r5: FhirDosage = { ...base, site };
    const r6: FhirR6DosageInstruction = { step: [{ component: [{ ...base, site: { concept: site } }] }] };
    for (const input of [[r5], r6, importCanonicalCourse([r5])]) {
      const before = structuredClone(input);
      const perEye = allocation === "per-target";
      const expected = perEye ? "หยอดตาข้างละ 2 หยด ทุก 8 ชั่วโมง." : "หยอดครั้งละ 2 หยด ทุก 8 ชั่วโมง ที่ตาทั้งสองข้าง.";
      expect(formatSig(input, "long", thai)).toBe(expected);
      let calls = 0;
      expect(formatSig(input, "long", { locale: "th-TH", realizationMode: "normalized",
        i18n: { inherit: "th", formatLong(context) {
          calls++;
          expect(context.defaultText).toBe(expected);
          expect(context.formatDefault("long")).toBe(expected);
          return "[" + context.defaultText + "]";
        } }
      })).toBe("[" + expected + "]");
      expect(calls).toBe(1);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: perEye ? 48 : 24 });
      expect(input).toStrictEqual(before);
    }
  }
});
