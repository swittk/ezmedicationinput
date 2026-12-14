import { describe, expect, it } from "vitest";
import { derivedTimingCode, timingCodeFingerprint, numericCadenceFingerprint,
  validDerivedTimingCode, type DerivedTimingCode } from "../src/timing-summary";
import { DOSAGE_RENDERED_INSTRUCTION_R5_URL, DOSAGE_RECONCILIATION_SOURCE_URL,
  reconcileDerivedTimingCode, getDosageSourceOwnership } from "../src/dosage-course";
import { FhirPeriodUnit, type FhirDosage, type FhirCodeableConcept } from "../src/types";

const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
const known = [
  { code: "QD", frequency: 1,
    bare: 'cadence-code-v1:[null,"http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation","QD"]',
    text: 'cadence-code-v1:["QD","http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation","QD"]',
    repeat: 'cadence-repeat-v1:["number:1","undefined","number:1","undefined","string:d"]' },
  { code: "BID", frequency: 2,
    bare: 'cadence-code-v1:[null,"http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation","BID"]',
    text: 'cadence-code-v1:["BID","http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation","BID"]',
    repeat: 'cadence-repeat-v1:["number:2","undefined","number:1","undefined","string:d"]' },
  { code: "TID", frequency: 3,
    bare: 'cadence-code-v1:[null,"http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation","TID"]',
    text: 'cadence-code-v1:["TID","http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation","TID"]',
    repeat: 'cadence-repeat-v1:["number:3","undefined","number:1","undefined","string:d"]' },
  { code: "QID", frequency: 4,
    bare: 'cadence-code-v1:[null,"http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation","QID"]',
    text: 'cadence-code-v1:["QID","http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation","QID"]',
    repeat: 'cadence-repeat-v1:["number:4","undefined","number:1","undefined","string:d"]' }
];
const bid: DerivedTimingCode = { derivedTimingCode: known[1].text, derivedTimingRepeat: known[1].repeat };
function selectedRow(proof: Partial<DerivedTimingCode> | undefined = bid): FhirDosage {
  return { timing: { code: { text: "BID", coding: [{ system, code: "BID" }] },
    repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
    extension: proof ? [{ url: DOSAGE_RENDERED_INSTRUCTION_R5_URL, extension: [
      ...(proof.derivedTimingCode === undefined ? [] : [{ url: "derivedTimingCode", valueString: proof.derivedTimingCode }]),
      ...(proof.derivedTimingRepeat === undefined ? [] : [{ url: "derivedTimingRepeat", valueString: proof.derivedTimingRepeat }])
    ] }] : [] };
}

describe("Finite selected cadence proof encoding", () => {
  for (const baseline of known) {
    it.each([false, true])("preserves legacy " + baseline.code + " proof bytes with text=%s", text => {
      const concept = { coding: [{ system, code: baseline.code }], ...(text ? { text: baseline.code } : {}) };
      const recurrence = { frequency: baseline.frequency, period: 1, periodUnit: FhirPeriodUnit.Day };
      const expected = { derivedTimingCode: text ? baseline.text : baseline.bare,
        derivedTimingRepeat: baseline.repeat };
      expect(timingCodeFingerprint(concept)).toBe(expected.derivedTimingCode);
      expect(numericCadenceFingerprint(recurrence)).toBe(expected.derivedTimingRepeat);
      expect(derivedTimingCode(true, concept, recurrence)).toEqual(expected);
      expect(validDerivedTimingCode(expected)).toBe(true);
      expect(derivedTimingCode(false, concept, recurrence)).toBeUndefined();
    });
  }

  const changed: Array<{ label: string; repeat: NonNullable<FhirDosage["timing"]>["repeat"] }> = [
    { label: "three daily", repeat: { frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Day } },
    { label: "five daily", repeat: { frequency: 5, period: 1, periodUnit: FhirPeriodUnit.Day } },
    { label: "explicit maximum", repeat: { frequency: 2, frequencyMax: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
    { label: "two-day interval", repeat: { frequency: 2, period: 2, periodUnit: FhirPeriodUnit.Day } },
    { label: "weekly interval", repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Week } },
    { label: "cleared recurrence", repeat: undefined }
  ];
  it.each(changed)("retires the selected BID alias after $label", ({ repeat }) => {
    const row = selectedRow();
    row.timing!.repeat = repeat;
    const selected = reconcileDerivedTimingCode(row);
    expect(selected.timing?.code).toBeUndefined();
    expect(selected.timing?.repeat?.frequency).toBe(repeat?.frequency);
    expect(selected.timing?.repeat?.period).toBe(repeat?.period);
    expect(selected.timing?.repeat?.periodUnit).toBe(repeat?.periodUnit);
    const retained = selected.extension?.find(field => field.url === DOSAGE_RECONCILIATION_SOURCE_URL)?.extension;
    expect(retained?.find(field => field.url === "derivedTimingCode")?.valueString).toBe(bid.derivedTimingCode);
    expect(retained?.find(field => field.url === "derivedTimingRepeat")?.valueString).toBe(bid.derivedTimingRepeat);
    expect(retained?.find(field => field.url === "timingCode")?.valueCodeableConcept?.coding?.[0])
      .toEqual({ system, code: "BID" });
    expect(getDosageSourceOwnership(selected)?.derivedTimingCode).toBeUndefined();
  });

  it("keeps the generated code when only dose and safety change", () => {
    const row = selectedRow();
    row.doseAndRate = [{ doseQuantity: { value: 2, unit: "tablet" } }];
    row.maxDosePerPeriod = [{ numerator: { value: 8, unit: "tablet" },
      denominator: { value: 1, unit: "day" } }];
    const selected = reconcileDerivedTimingCode(row);
    expect(selected.timing?.code?.coding?.[0].code).toBe("BID");
    expect(selected.doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(selected.maxDosePerPeriod?.[0].numerator?.value).toBe(8);
    expect(getDosageSourceOwnership(selected)?.derivedTimingRepeat).toBe(bid.derivedTimingRepeat);
  });

  const codes: Array<{ label: string; concept: FhirCodeableConcept }> = [
    { label: "another standard code", concept: { coding: [{ system, code: "QID" }] } },
    { label: "independent foreign code", concept: { coding: [{ system: "urn:clinic:cadence", code: "BID" }] } },
    { label: "qualified display", concept: { coding: [{ system, code: "BID", display: "Clinic twice daily" }] } },
    { label: "independent text", concept: { text: "Only on clinic days", coding: [{ system, code: "BID" }] } }
  ];
  it.each(codes)("preserves a changed $label", ({ concept }) => {
    const row = selectedRow();
    row.timing!.code = concept;
    row.timing!.repeat!.frequency = 3;
    const selected = reconcileDerivedTimingCode(row);
    expect(selected.timing?.code?.coding?.[0]).toEqual(concept.coding?.[0]);
    expect(selected.timing?.code?.text).toBe(concept.text);
    expect(selected.timing?.repeat?.frequency).toBe(3);
  });

  it.each([false, true])("does not equate unsupported fields with proof present=%s", proof => {
    const row = selectedRow(proof ? bid : {});
    row.timing!.code = { coding: [{ system: "urn:clinic:cadence", code: "clinic-days" }] };
    row.timing!.repeat = undefined;
    expect(timingCodeFingerprint(row.timing!.code)).toBeUndefined();
    expect(numericCadenceFingerprint(row.timing!.repeat)).toBeUndefined();
    const selected = reconcileDerivedTimingCode(row);
    expect(selected.timing?.code?.coding?.[0]).toEqual({ system: "urn:clinic:cadence", code: "clinic-days" });
  });

  const invalid: Array<{ label: string; proof: Partial<DerivedTimingCode> | undefined }> = [
    { label: "missing", proof: undefined },
    { label: "missing numeric baseline", proof: { derivedTimingCode: bid.derivedTimingCode } },
    { label: "unknown version", proof: { ...bid, derivedTimingCode: bid.derivedTimingCode.replace("-v1:", "-v2:") } },
    { label: "unsupported old count", proof: { ...bid,
      derivedTimingRepeat: 'cadence-repeat-v1:["number:5","undefined","number:1","undefined","string:d"]' } },
    { label: "mismatched code and numeric baseline", proof: { ...bid, derivedTimingCode: known[0].text } }
  ];
  it.each(invalid)("retains an independent BID conflict with $label proof", ({ proof }) => {
    const row = selectedRow(proof);
    if (proof === undefined) row.extension = [];
    row.timing!.repeat!.frequency = 3;
    expect(validDerivedTimingCode(proof)).toBe(false);
    const selected = reconcileDerivedTimingCode(row);
    expect(selected.timing?.code?.coding?.[0].code).toBe("BID");
    expect(selected.timing?.repeat?.frequency).toBe(3);
  });
});
