import { describe, expect, it } from "vitest";

import { FhirPeriodUnit, formatSig, hasUntranslatedText, type FhirR6DosageInstruction } from "../src/index";

import * as full628888 from "../src/index";

describe("FULL6288888445 selected action and condition wording", () => {

  it("B05 reports an English short tablet beside an authoritative long-only translation", () => {
    const locale = "x-628888-dose";
    const input: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
    }] }] };
    const before = structuredClone(input);
    const options = { locale, realizationMode: "normalized" as const };
    const long = "Prendre 1 comprimé chaque jour à 08:00.";
    let calls = 0;
    const registration = { locale, doseUnitLabels: { tab: { short: "cp", long: "comprimé" } },
      formatLong: () => { calls++; return long; } };
    full628888.registerSigLocalization(registration);
    expect(formatSig(input, "short", options)).toBe("1 tab 1x/d 08:00");
    expect(formatSig(input, "long", options)).toBe(long);
    expect(hasUntranslatedText(input, locale)).toBe(true);
    expect(calls).toBe(1);
    full628888.registerSigLocalization({ ...registration, formatShort: () => "1 cp par jour à 08:00" });
    expect(formatSig(input, "short", options)).toBe("1 cp par jour à 08:00");
    expect(hasUntranslatedText(input, locale)).toBe(false);
    expect(calls).toBe(1);
    expect(input).toStrictEqual(before);
  });
});
