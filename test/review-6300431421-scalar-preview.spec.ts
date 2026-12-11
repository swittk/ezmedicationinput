import { expect, it } from "vitest";
import { FhirPeriodUnit, formatSig, hasUntranslatedText, registerSigLocalization,
  type FhirR6DosageInstruction } from "../src";

it("FULL6300431421 B04 credits short unit labels only to the renderer of that dose", () => {
  const locale = "x-6300431421-dose";
  const options = { locale, realizationMode: "normalized" } as const;
  const timing = { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } };
  const input: FhirR6DosageInstruction = { step: [{ component: [{
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing
  }] }] };
  const before = structuredClone(input), calls: string[] = [];
  const label = { short: "cp", long: "comprimé" };
  const external = { locale, doseUnitLabels: { tab: label, tablet: label },
    formatLong: () => { calls.push("external long"); return "Prendre 1 comprimé chaque jour à 08:00."; } };
  registerSigLocalization({ ...external,
    formatDose: () => { calls.push("external amount"); return "1 cp"; }
  });
  expect(formatSig(input, "short", options)).toBe("1 tab 1x/d 08:00");
  expect(hasUntranslatedText(input, locale)).toBe(true);
  expect(calls).toEqual([]);
  expect(input).toStrictEqual(before);

  const ranges = (unit: string): FhirR6DosageInstruction => ({ step: [{ component: [{
    doseAndRate: [{ doseRange: { low: { value: 1, unit: "tab" }, high: { value: 2, unit } } }], timing
  }] }] });
  registerSigLocalization({ ...external, formatDose: () => { calls.push("range"); return "1 cp – 2 cp"; } });
  const compact = ranges("tab"), endpoints = ranges("tablet");
  expect(formatSig(compact, "short", options)).toContain("1-2 tab");
  expect(hasUntranslatedText(compact, locale)).toBe(true);
  expect(calls).toEqual([]);
  expect(formatSig(endpoints, "short", options)).toContain("1 cp – 2 cp");
  expect(hasUntranslatedText(endpoints, locale)).toBe(false);
  expect(calls).toEqual(["range"]);

  registerSigLocalization({ ...external,
    formatShort: () => { calls.push("external short"); return "1 cp par jour à 08:00"; }
  });
  expect(formatSig(input, "short", options)).toBe("1 cp par jour à 08:00");
  expect(hasUntranslatedText(input, locale)).toBe(false);
  expect(calls).toEqual(["range", "external short"]);
  expect(input).toStrictEqual(before);
});
