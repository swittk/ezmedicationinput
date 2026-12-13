import { expect, it } from "vitest";
import {
  importCanonicalCourse, listMedicationSurfaceSegmenters, parseSig, registerMedicationSurfaceSegmenter
} from "../src";

const thai = listMedicationSurfaceSegmenters().find(pack => pack.locale === "th")!;

it("keeps a compact fractional amount and its meal qualifier with equivalent Thai word boundaries", () => {
  registerMedicationSurfaceSegmenter({ ...thai, segment: input => thai.segment(input) });
  try {
    const p = parseSig("กิน 1/2เม็ดหลังอาหาร", { locale: "th" });
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual(["PC"]);
    }
  } finally { registerMedicationSurfaceSegmenter(thai); }
});

it("uses the configured unit only at a selected word boundary", () => {
  registerMedicationSurfaceSegmenter({ ...thai, segment: input => input === "ชิ้นเช้า"
    ? [{ segment: "ชิ้น", index: 0 }, { segment: "เช้า", index: "ชิ้น".length }]
    : thai.segment(input) });
  try {
    const source = "กิน 2ชิ้นเช้า";
    const unconfigured = parseSig(source, { locale: "th" });
    expect(unconfigured.fhir[0].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    const configured = parseSig(source, { locale: "th", unitMap: { "ชิ้น": "tab" } });
    expect(configured.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2, unit: "tab" });
    expect(configured.fhir[0].timing?.repeat?.when).toEqual(["MORN"]);
  } finally { registerMedicationSurfaceSegmenter(thai); }
});

it("retains Thai morning and evening doses when another script is registered", () => {
  registerMedicationSurfaceSegmenter({
    locale: "ko", script: /[\uac00-\ud7a3]/u, segment: input => [{ segment: input, index: 0 }]
  });
  const p = parseSig("กิน 2เม็ดเช้า, 3เม็ดเย็น 1 สัปดาห์", { locale: "th" });
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity)).toMatchObject([
      { value: 2, unit: "tab" }, { value: 3, unit: "tab" }
    ]);
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"]]);
  }
});
