import { beforeAll, describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toDosageDetails, toFhirR5Dosages, withPrimitiveTranslation,
  type FhirDosage, type FhirR6DosageInstruction
} from "../src";
import { getDosageSourceOwnership, markFreshDoseSource, DOSAGE_RENDERED_INSTRUCTION_R5_URL } from "../src/dosage-course";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const en = { locale: "en", realizationMode: "normalized" } as const;
const th = { locale: "th", realizationMode: "normalized" } as const;
const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3,
  durationUnit: FhirPeriodUnit.Day, durationValue: 7,
  frequencyDefaults: { byFrequency: { "freq:3/d": ["07:00", "13:00", "19:00"] } }
};
const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
const source = "Take 2 capsules twice daily.";
let selected: ReturnType<typeof parseSig>;
beforeAll(() => { selected = parseSig(source); });

function row(input: FhirDosage[] | FhirR6DosageInstruction) {
  return Array.isArray(input) ? input[0] : input.step![0].component[0];
}
function persistedViews(input: FhirDosage[] | FhirR6DosageInstruction) {
  const r5 = fresh(toFhirR5Dosages(fresh(input)));
  const r6 = fresh(toDosageDetails(r5));
  const second5 = fresh(toFhirR5Dosages(r6));
  const second6 = fresh(toDosageDetails(second5));
  return [input, r5, r6, second5, second6];
}
function conflict(input: FhirDosage[] | FhirR6DosageInstruction) {
  for (const view of persistedViews(input)) {
    const dose = importCanonicalCourse(view).stages[0].administrations[0];
    expect(dose.schedule?.code?.coding?.[0].code).toBe("BID");
    expect(dose.schedule?.recurrence?.frequency).toBe(3);
    expect(formatSig(view, "long", en)).toContain("Timing requires review");
    expect(formatSig(view, "long", th)).toContain("ต้องตรวจสอบช่วงเวลา");
    const error = expect.objectContaining({ code: "timing-code-repeat-conflict" });
    expect(() => nextDueDoses(view, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ ...query, dosage: view })).toThrowError(error);
  }
}

describe("selected daily code derivation through persisted edits", () => {
  it("uses the edited recurrence in both wire versions, all previews and actual administrations", () => {
    for (const base of [selected.fhir, selected.fhirNext]) {
      const edited = fresh(base);
      expect(getDosageSourceOwnership(row(edited))?.derivedTimingCode).toBeDefined();
      row(edited).timing!.repeat!.frequency = 3;
      for (const view of persistedViews(edited)) {
        const administration = importCanonicalCourse(view).stages[0].administrations[0];
        expect(administration.schedule?.code).toBeUndefined();
        expect(administration.schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
        const english = formatSig(view, "long", en), thai = formatSig(view, "long", th);
        expect(english).toMatch(/2 capsules.*three times daily/);
        expect(thai).toMatch(/2 แคปซูล.*วันละ 3 ครั้ง/);
        expect(english).not.toMatch(/BID|twice daily|review/);
        expect(thai).not.toMatch(/BID|วันละ 2 ครั้ง|ต้องตรวจสอบ/);
        expect(nextDueDoses(view, query)).toEqual([
          "2027-01-04T07:00:00+00:00", "2027-01-04T13:00:00+00:00", "2027-01-04T19:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 42, unit: "cap" });
      }
      const converted = toDosageDetails(toFhirR5Dosages(edited));
      // A source carrier may retain the author's header; normalized previews
      // above must still use the edited recurrence.
      expect(converted.renderedInstruction ?? source).toBe(source);
      expect(JSON.stringify(converted)).toContain(source);
      expect(JSON.stringify(converted)).toContain('"url":"timingCode"');
      expect(JSON.stringify(converted)).toContain('"code":"BID"');
      expect(getDosageSourceOwnership(row(converted))?.derivedTimingCode).toBeUndefined();
    }
  });

  it("keeps the existing code when only the amount and maximum change", () => {
    const edited = fresh(selected.fhirNext);
    row(edited).doseAndRate![0].doseQuantity!.value = 3;
    edited.safety = { doseLimit: [{ scope: "period", valueQuantity: { value: 6, unit: "cap" },
      period: { value: 1, unit: "d" } }] };
    for (const view of persistedViews(edited)) {
      const administration = importCanonicalCourse(view).stages[0].administrations[0];
      expect(administration.schedule?.code?.coding?.[0]).toMatchObject({ system, code: "BID" });
      expect(administration.schedule?.recurrence?.frequency).toBe(2);
      expect(formatSig(view, "long", en)).toMatch(/3 capsules.*twice daily/);
      expect(formatSig(view, "long", th)).toMatch(/3 แคปซูล.*วันละ 2 ครั้ง/);
      expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 42, unit: "cap" });
      expect(getDosageSourceOwnership(row(view))?.derivedTimingCode).toBeDefined();
    }
  });

  it("keeps semantically equal independently asserted standard codes independent", () => {
    const raw: FhirDosage[] = [{
      doseAndRate: [{ doseQuantity: { value: 2, unit: "cap" } }],
      timing: { code: { coding: [{ system, code: "BID" }] },
        repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
    }];
    const saved = fresh(toDosageDetails(fresh(raw)));
    for (const independent of [raw, saved]) {
      expect(getDosageSourceOwnership(row(independent))?.derivedTimingCode).toBeUndefined();
      row(independent).timing!.repeat!.frequency = 3;
      conflict(independent);
    }
  });

  it("does not infer derivation from a saved whole-row fingerprint when the selected proof is absent", () => {
    const raw = fresh(selected.fhir);
    raw[0].extension = raw[0].extension?.map(marker => marker.url !== DOSAGE_RENDERED_INSTRUCTION_R5_URL
      ? marker : { ...marker, extension: marker.extension?.map(field => field.url !== "row" ? field
        : { ...field, extension: field.extension?.filter(child =>
          child.url !== "derivedTimingCode" && child.url !== "derivedTimingRepeat" && child.url !== "derivedTiming") }).filter(field =>
        field.url !== "derivedTimingCode" && field.url !== "derivedTimingRepeat" && field.url !== "derivedTiming") });
    expect(getDosageSourceOwnership(raw[0])?.derivedTimingCode).toBeUndefined();
    raw[0].timing!.repeat!.frequency = 3;
    conflict(raw);
  });

  it("preserves a changed standard code and its current conflict", () => {
    const raw = fresh(selected.fhirNext);
    row(raw).timing!.code = { coding: [{ system, code: "BID" }], text: "Independent twice-daily instruction" };
    row(raw).timing!.repeat!.frequency = 3;
    conflict(raw);
    const r6 = toDosageDetails(toFhirR5Dosages(raw));
    expect(row(r6).timing?.code?.text).toBe("Independent twice-daily instruction");
    expect(getDosageSourceOwnership(row(r6))?.derivedTimingCode).toBeUndefined();
  });

  it("preserves qualified and foreign code metadata instead of retiring it as a generated alias", () => {
    const cases = [
      { coding: [{ system, code: "BID", display: "Only under supervision",
        _display: withPrimitiveTranslation(undefined, "th", "เฉพาะเมื่อมีผู้ดูแล") }] },
      { coding: [{ system: "urn:clinic:supervision", code: "BID", display: "At the clinic" }] },
    ];
    for (const code of cases) {
      const raw = fresh(selected.fhirNext);
      row(raw).timing!.code = fresh(code);
      row(raw).timing!.repeat!.frequency = 3;
      for (const view of persistedViews(raw)) {
        expect(importCanonicalCourse(view).stages[0].administrations[0].schedule?.code).toMatchObject(code);
        const english = formatSig(view, "long", en), thai = formatSig(view, "long", th);
        expect(english).toContain(code.coding[0].display);
        if (code.coding[0].system === system) {
          expect(thai).toContain("เฉพาะเมื่อมีผู้ดูแล");
          expect(() => nextDueDoses(view, query)).toThrowError(expect.objectContaining({ code: "timing-code-repeat-conflict" }));
        } else {
          expect(english).toContain("three times daily");
          expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 42, unit: "cap" });
        }
      }
    }
  });

  it("keeps an independently edited code after its original derivation is retired", () => {
    const raw = fresh(selected.fhirNext);
    row(raw).timing!.code = { coding: [{ system, code: "TID" }], text: "TID" };
    row(raw).timing!.repeat!.frequency = 3;
    const saved = toDosageDetails(toFhirR5Dosages(raw));
    expect(getDosageSourceOwnership(row(saved))?.derivedTimingCode).toBeUndefined();
    row(saved).timing!.code = { coding: [{ system, code: "BID" }], text: "BID" };
    conflict(saved);
  });

  it("does not revive the generated cadence after clearing either code or recurrence", () => {
    for (const clear of ["code", "repeat"] as const) {
      const raw = fresh(selected.fhirNext);
      delete row(raw).timing![clear];
      for (const view of persistedViews(raw)) {
        const schedule = importCanonicalCourse(view).stages[0].administrations[0].schedule;
        expect(schedule?.code).toBeUndefined();
        if (clear === "code") {
          expect(schedule?.recurrence?.frequency).toBe(2);
          expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 28, unit: "cap" });
        } else {
          expect(schedule?.recurrence?.frequency).toBeUndefined();
          expect(formatSig(view, "long", en)).not.toMatch(/BID|twice daily/);
          expect(formatSig(view, "long", th)).not.toMatch(/BID|วันละ 2 ครั้ง/);
          expect(() => calculateTotalUnits({ ...query, dosage: view })).toThrow();
        }
      }
    }
  });

  it.each([
    ["once daily", "QD"], ["three times daily", "TID"], ["four times daily", "QID"]
  ])("reconciles %s after its selected daily count is edited", (phrase, code) => {
    const parsed = parseSig("Take 1 tablet " + phrase + ".");
    for (const base of [parsed.fhir, parsed.fhirNext]) {
      const raw = fresh(base);
      expect(row(raw).timing?.code?.coding?.[0].code).toBe(code);
      expect(getDosageSourceOwnership(row(raw))?.derivedTimingCode).toBeDefined();
      row(raw).timing!.repeat!.frequency = 2;
      for (const input of persistedViews(raw)) {
        const dose = importCanonicalCourse(input).stages[0].administrations[0];
        expect(dose.schedule?.code).toBeUndefined();
        expect(dose.schedule?.recurrence?.frequency).toBe(2);
        expect(formatSig(input, "long", en)).toMatch(/1 tablet.*twice daily/);
        expect(formatSig(input, "long", th)).toMatch(/1 เม็ด.*วันละ 2 ครั้ง/);
        expect(nextDueDoses(input, query).slice(0, 2)).toEqual([
          "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 14, unit: "tab" });
      }
    }
  });

  it("requires a complete coherent derivation before retiring a standard cadence", () => {
    for (const kind of ["unknown", "malformed", "different-cadence"] as const) {
      const raw = fresh(selected.fhirNext);
      const marker = row(raw).extension!.find(value => value.url === DOSAGE_RENDERED_INSTRUCTION_R5_URL)!;
      const repeatProof = marker.extension!.find(value => value.url === "derivedTimingRepeat")!;
      expect(repeatProof.valueString).toContain("cadence-repeat-v1:");
      repeatProof.valueString = kind === "unknown" ? repeatProof.valueString!.replace("-v1:", "-v9:")
        : kind === "malformed" ? "cadence-repeat-v1:unsupported"
        : repeatProof.valueString!.replace("number:2", "number:4");
      row(raw).timing!.repeat!.frequency = 3;
      conflict(raw);
    }
  });

  it("keeps selected temporal authority independent of source-wording coverage", () => {
    const proof = getDosageSourceOwnership(selected.fhir[0])!;
    expect(proof.derivedTimingCode).toBeDefined();
    expect(proof.derivedTimingRepeat).toBeDefined();
    const raw: FhirDosage = {
      doseAndRate: fresh(selected.fhir[0].doseAndRate),
      timing: fresh(selected.fhir[0].timing)
    };
    // Exercise the native producer's retained temporal proof with no certified
    // wording. The evidence comes from the actual selected parse above.
    markFreshDoseSource(raw, false, false, false, {
      derivedTimingCode: proof.derivedTimingCode!, derivedTimingRepeat: proof.derivedTimingRepeat!
    });
    raw.timing!.repeat!.frequency = 3;
    for (const input of persistedViews([raw])) {
      const dose = importCanonicalCourse(input).stages[0].administrations[0];
      expect(dose.schedule?.code).toBeUndefined();
      expect(dose.schedule?.recurrence?.frequency).toBe(3);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 42, unit: "cap" });
    }
  });

  it("does not certify two independently selected equal authored cadences", () => {
    const parsed = parseSig("Take 1 tablet twice daily BID.");
    expect(parsed.meta.canonical.clauses[0].schedule?.frequency).toBe(2);
    expect(parsed.meta.canonical.clauses[0].schedule?.cadenceCodeDerived).toBeUndefined();
    const raw = fresh(parsed.fhir);
    expect(getDosageSourceOwnership(raw[0])?.derivedTimingCode).toBeUndefined();
    raw[0].timing!.repeat!.frequency = 3;
    conflict(raw);
  });
});
