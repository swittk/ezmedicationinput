import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  toDosageDetails, toFhirR5Dosages, type FhirDosage, type FhirExtension
} from "../src";
import {
  decodeDerivedTimingProof, derivedTimingCode, encodeDerivedTimingProof, numericCadenceFingerprint
} from "../src/timing-summary";
import {
  DOSAGE_RENDERED_INSTRUCTION_R5_URL, getDosageSourceOwnership,
  hasUnrecognizedEditMetadata, readSourceBaseline
} from "../src/dosage-course";

const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const proof = (code: string, frequency: number, text: boolean) => derivedTimingCode(true, {
  coding: [{ system, code }], ...(text ? { text: code } : {})
}, { frequency, period: 1, periodUnit: "d" })!;
const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3,
  frequencyDefaults: { byFrequency: { "freq:3/d": ["07:00", "13:00", "19:00"] } }
};
function conflict(fields: FhirExtension[]) {
  const row: FhirDosage = {
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { code: { text: "BID", coding: [{ system, code: "BID" }] },
      repeat: { frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Day } },
    extension: [{ url: DOSAGE_RENDERED_INSTRUCTION_R5_URL, extension: [
      { url: "sourceAgreement", valueBoolean: false }, ...fields
    ] }]
  };
  const r5 = toFhirR5Dosages([fresh(row)]);
  const r6 = toDosageDetails(fresh(r5));
  for (const input of [[row], fresh(r5), fresh(r6)]) {
    const administration = importCanonicalCourse(input).stages[0].administrations[0];
    expect(administration.schedule?.code?.coding?.[0].code).toBe("BID");
    expect(administration.schedule?.recurrence?.frequency).toBe(3);
    const error = expect.objectContaining({ code: "timing-code-repeat-conflict" });
    expect(() => nextDueDoses(input, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ ...query, dosage: input,
      durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toThrowError(error);
  }
}

describe("lossless R5 source proof codecs", () => {
  it.each([
    ["QD", 1, false], ["QD", 1, true], ["BID", 2, false], ["BID", 2, true],
    ["TID", 3, false], ["TID", 3, true], ["QID", 4, false], ["QID", 4, true]
  ] as const)("preserves both exact %s proof strings with text presence %s %s", (code, frequency, text) => {
    const original = proof(code, frequency, text);
    const encoded = encodeDerivedTimingProof(original);
    expect(encoded).toBe("v1:" + code + (text ? ":text" : ""));
    // This is the finite codec domain, not a snapshot of a caller dosage.
    expect(decodeDerivedTimingProof(encoded)).toEqual(original);
    expect(original.derivedTimingRepeat).toBe(numericCadenceFingerprint({
      frequency, period: 1, periodUnit: "d"
    }));
  });

  it("leaves partial, qualified and incoherent legacy pairs outside the compact domain", () => {
    const original = proof("BID", 2, true);
    for (const candidate of [
      { derivedTimingCode: original.derivedTimingCode },
      { ...original, derivedTimingCode: original.derivedTimingCode.replace("BID", "bid") },
      { ...original, derivedTimingCode: "cadence-code-v1:qualified" },
      { ...original, derivedTimingRepeat: numericCadenceFingerprint({
        frequency: 2, frequencyMax: 2, period: 1, periodUnit: "d"
      }) },
      { ...original, derivedTimingRepeat: numericCadenceFingerprint({
        frequency: 2, period: 2, periodUnit: "d"
      }) }
    ]) expect(encodeDerivedTimingProof(candidate)).toBeUndefined();
    const fields: FhirExtension[] = [
      { url: "derivedTimingCode", valueString: original.derivedTimingCode },
      { url: "derivedTimingRepeat", valueString: "cadence-repeat-v9:unsupported" }
    ];
    const supplied: FhirDosage = { timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [{ url: DOSAGE_RENDERED_INSTRUCTION_R5_URL, extension: [
        { url: "sourceAgreement", valueBoolean: false }, ...fields
      ] }] };
    const output = toFhirR5Dosages([supplied])[0];
    expect(getDosageSourceOwnership(output)).toMatchObject({
      derivedTimingCode: original.derivedTimingCode, derivedTimingRepeat: "cadence-repeat-v9:unsupported"
    });
    expect(output.extension?.some(marker => marker.extension?.some(field => field.url === "derivedTiming"))).toBe(false);
  });

  it.each(["v9:BID:text", "v1:QOD:text", "v1:BID:unknown", "v1:bid:text", "v1:BID:text:extra"])(
    "keeps an independently conflicting cadence for unsupported proof %s", valueCode => {
      expect(decodeDerivedTimingProof(valueCode)).toBeUndefined();
      conflict([{ url: "derivedTiming", valueCode }]);
    });

  it("keeps a conflict when the compact proof is absent or has the wrong FHIR value type", () => {
    conflict([]);
    conflict([{ url: "derivedTiming", valueString: "v1:BID:text" }]);
  });

  it("does not choose between contradictory compact and legacy proof owners", () => {
    const other = proof("QID", 4, true);
    conflict([
      { url: "derivedTiming", valueCode: "v1:BID:text" },
      { url: "derivedTimingCode", valueString: other.derivedTimingCode },
      { url: "derivedTimingRepeat", valueString: other.derivedTimingRepeat }
    ]);
  });

  it("reads the two original baseline strings without introducing clinical fields", () => {
    const projection = "clinical-v2:aaaa2b261178bd9c", text = "a5ac800e5b68c7c8";
    const compact = { url: "sourceBaseline", valueString: "v1:" + projection.length + ":" + projection + text };
    const expected = { projection, text };
    expect(readSourceBaseline([compact])).toEqual(expected);
    expect(readSourceBaseline([
      { url: "projectionFingerprint", valueString: projection },
      { url: "textFingerprint", valueString: text }
    ])).toEqual(expected);
    expect(readSourceBaseline([
      { url: "projectionFingerprint", valueString: "older" }, compact
    ])).toEqual({ projection: "older", text });
    for (const pair of [["", ""], ["proof:with:delimiters", "second:proof"], ["หลักฐาน", "clock\"proof"]]) {
      expect(readSourceBaseline([{ url: "sourceBaseline",
        valueString: "v1:" + pair[0].length + ":" + pair[0] + pair[1] }]))
        .toEqual({ projection: pair[0], text: pair[1] });
    }
    for (const valueString of [
      '["only one"]', '["projection",3]', '{"dose":1}', "unsupported", "v2:1:xy",
      "v1:-1:xy", "v1:01:xy", "v1:3:xy", "v1:9007199254740992:x", "v1::xy"
    ]) {
      const field = { url: "sourceBaseline", valueString };
      expect(readSourceBaseline([field])).toEqual({});
      expect(hasUnrecognizedEditMetadata({
        url: DOSAGE_RENDERED_INSTRUCTION_R5_URL, extension: [field]
      })).toBe(true);
    }
  });
});
