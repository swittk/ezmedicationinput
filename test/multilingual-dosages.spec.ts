import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { parseInstructionActions } from "../src";
import { describe, expect, it } from "vitest";
import {
  areDosagesEquivalent, calculateTotalUnits, combineMultilingualDosages, compareDosages, hasUntranslatedText, FhirPeriodUnit, formatSig, fromFhir, fromFhirDosage,
  getPrimitiveLanguage, getPrimitiveTranslation, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages,
  withPrimitiveLanguage, withPrimitiveTranslation
} from "../src";
import type { FhirCoding, FhirDosage, FhirR6DosageInstruction, FhirR6PrimitiveElement, MultilingualDosageInput } from "../src";
import { DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, PRN_TRIGGER_PHASE_EXTENSION_URL } from "../src/fhir";

const SNOMED = "http://snomed.info/sct";
const timing = (frequency: number) => ({ repeat: { frequency, period: 1, periodUnit: FhirPeriodUnit.Day } });
const tablet = (value = 1): FhirDosage => ({
  route: { coding: [{ system: SNOMED, code: "26643006" }] },
  timing: timing(2),
  doseAndRate: [{ doseQuantity: { value, unit: "tab" } }]
});
const supply = (dosage: FhirDosage[] | FhirR6DosageInstruction, days: number) =>
  calculateTotalUnits({ dosage, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
    durationValue: days, durationUnit: FhirPeriodUnit.Day, timeZone: "UTC" });
const simpleEnglish = "1 tab po bid";
const simpleThai = "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง";
const pair = (lexical: string, other: MultilingualDosageInput) =>
  combineMultilingualDosages({ en: parseSig(lexical, { locale: "en" }), th: other });

function success(result: ReturnType<typeof combineMultilingualDosages>) {
  expect(result.ok, result.ok ? undefined : JSON.stringify(result.conflicts)).toBe(true);
  if (!result.ok) throw new Error("Expected agreement");
  return result;
}

describe("combineMultilingualDosages", () => {
  it("combines independently parsed bilingual prescriptions and retains authored SIGs", () => {
    const th = parseSig(simpleThai, { locale: "th" }), en = parseSig(simpleEnglish, { locale: "en" });
    const output = success(combineMultilingualDosages({ th, en }));
    expect(output.primaryLocale).toBe("th");
    expect(output.fhir).toHaveLength(1);
    expect(output.fhirNext.renderedInstruction).toBe(simpleThai);
    expect(getPrimitiveLanguage(output.fhirNext._renderedInstruction)).toBe("th");
    expect(getPrimitiveTranslation(output.fhirNext._renderedInstruction, "en-US")).toBe(simpleEnglish);
    expect(output.fhirNext._renderedInstruction?.extension?.find(entry => entry.url.endsWith("/translation"))
      ?.extension?.find(entry => entry.url === "content")?.valueMarkdown).toBe(simpleEnglish);
    expect(fromFhir(output.fhirNext).fhirNext._renderedInstruction).toEqual(output.fhirNext._renderedInstruction);
    expect(projectCanonicalCourse(importCanonicalCourse(output.fhir)).fhirNext._renderedInstruction)
      .toEqual(output.fhirNext._renderedInstruction);
    expect(supply(output.fhir, 2)).toMatchObject({ totalUnits: 4, unit: "tab" });
    expect(supply(output.fhirNext, 2)).toMatchObject({ totalUnits: 4, unit: "tab" });
    expect(formatSig(output.fhirNext, "long", { locale: "th" })).toContain("วันละ 2 ครั้ง");
    expect(formatSig(output.fhirNext, "long", { locale: "en" })).toContain("twice daily");
    const reversed = success(combineMultilingualDosages({ th, en }, { primaryLocale: "en" }));
    expect(reversed.fhirNext.renderedInstruction).toBe(simpleEnglish);
  });

  it("preserves two stages with independent Thai and English input and mixed interchange versions", () => {
    const en = parseSig(`${simpleEnglish} x3d then 1 tab po qd`, { locale: "en" });
    const th = parseSig(`${simpleThai} 3 วัน จากนั้น รับประทานครั้งละ 1 เม็ด วันละ 1 ครั้ง`, { locale: "th" });
    const output = success(combineMultilingualDosages({ en: toFhirR5Dosages(en.fhir), th: th.fhirNext }));
    expect(output.fhir.map(row => row.sequence)).toEqual([1, 2]);
    expect(output.fhirNext.step?.map(step => step.component[0].timing?.repeat?.frequency)).toEqual([2, 1]);
    expect(supply(output.fhir, 5).totalUnits).toBe(8);
    expect(supply(output.fhirNext, 5).totalUnits).toBe(8);
  });

  it("aligns reordered concurrent left/right components by site without adding administrations", () => {
    const th = parseSig("หยอดตาซ้ายครั้งละ 1 หยด วันละ 4 ครั้ง; หยอดตาขวาครั้งละ 1 หยด วันละ 2 ครั้ง", { locale: "th" });
    const output = success(pair("1 drop OD BID; 1 drop OS QID", th));
    expect(output.fhir).toHaveLength(2);
    expect(output.fhirNext.step).toHaveLength(1);
    expect(output.fhirNext.step?.[0].component.map(a => [
      a.site?.concept?.coding?.[0].code, a.timing?.repeat?.frequency
    ])).toEqual([["1290032005", 2], ["1290031003", 4]]);
    expect(supply(output.fhir, 2)).toMatchObject({ totalUnits: 12, unit: "drop" });
    expect(supply(output.fhirNext, 2)).toMatchObject({ totalUnits: 12, unit: "drop" });
  });

  it("keeps a bilateral dose and matches independently authored mixed-version quantities", () => {
    const en = parseSig("1 drop OU BID");
    const th = parseSig("หยอดตาทั้งสองข้างครั้งละ 1 หยด วันละ 2 ครั้ง", { locale: "th" });
    const output = success(combineMultilingualDosages({ en: en.fhir[0], th: th.fhirNext }));
    expect(output.fhirNext.step?.[0].component).toHaveLength(1);
    expect(supply(output.fhir, 1)).toMatchObject({ totalUnits: 4, unit: "drop" });
    const small: FhirDosage = { ...tablet(), doseAndRate: [{ doseQuantity: { value: 500, unit: "mg" } }] };
    const large: FhirR6DosageInstruction = { step: [{ component: [
      { timing: timing(2), route: small.route, doseAndRate: [{ doseQuantity: { value: 0.5, unit: "g" } }] }
    ] }] };
    const mass = success(combineMultilingualDosages({ en: small, fr: large }, { primaryLocale: "fr" }));
    expect(mass.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 0.5, unit: "g" });
  });

  it.each([
    ["{tbl}", undefined, true],
    ["{tbl}", "tablets", true],
    ["1", undefined, false],
    ["1", "capsule", false]
  ] as const)("applies current count identity for %s with alternate display %s", (code, translatedUnit, agrees) => {
    const system = "http://unitsofmeasure.org";
    const authored = { value: 2, system, code, unit: "tablet" };
    const translated = { value: 2, system, code, ...(translatedUnit && { unit: translatedUnit }) };
    const r5: FhirDosage = { ...tablet(), doseAndRate: [{ doseQuantity: authored }] };
    const r6: FhirR6DosageInstruction = { step: [{ component: [
      { timing: r5.timing, route: r5.route, doseAndRate: [{ doseQuantity: translated }] }
    ] }] };
    const result = combineMultilingualDosages({ en: r5, th: r6 });
    if (agrees) {
      const output = success(result);
      expect(output.fhir[0].doseAndRate?.[0].doseQuantity).toEqual(authored);
      expect(output.fhirNext.step?.[0].component[0].doseAndRate?.[0].doseQuantity).toEqual(authored);
    } else {
      expect(result).toMatchObject({ ok: false, conflicts: [{ path: "stages[0].administrations[0].amounts" }] });
    }
  });

  it("distinguishes independent bilateral totals from per-target doses in mixed versions", () => {
    const site = { coding: [{ system: SNOMED, code: "40638003" }] };
    const total: FhirDosage = {
      site, route: { coding: [{ system: SNOMED, code: "54485002" }] }, timing: timing(2),
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }]
    };
    const other = (perTarget: boolean): FhirR6DosageInstruction => ({ step: [{ component: [{
      site: { concept: site }, route: total.route, timing: total.timing, doseAndRate: total.doseAndRate,
      ...(perTarget ? { modifierExtension: [{ url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: "per-target" }] } : {})
    }] }] });
    expect(combineMultilingualDosages({ en: total, th: other(true) })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].doseAllocation",
        primary: "total", other: "per-target" }]
    });
    const output = success(combineMultilingualDosages({ en: total, th: other(false) }));
    for (const dosage of [output.fhir, output.fhirNext])
      expect(supply(dosage, 1)).toMatchObject({ totalUnits: 2, unit: "drop" });
  });

  it("reports an actual dose, cadence, site, or indication difference", () => {
    expect(combineMultilingualDosages({ en: tablet(1), th: tablet(2) })).toMatchObject({
      ok: false, conflicts: [{
        locale: "th", primaryLocale: "en", path: "stages[0].administrations[0].amounts",
        primary: [{ quantity: { value: 1 } }], other: [{ quantity: { value: 2 } }]
      }]
    });
    expect(combineMultilingualDosages({ en: tablet(), th: { ...tablet(), timing: timing(3) } })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].schedule.recurrence.frequency", primary: 2, other: 3 }]
    });
    expect(pair("1 drop OD BID", parseSig("1 drop OS BID"))).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].target" }]
    });
    expect(pair("1 tab po q4h prn headache", parseSig("1 tab po q4h prn fever"))).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].asNeededFor" }]
    });
  });

  it("reports a typed procedure duration conflict before asking to pair wording", () => {
    const en = parseSig("Swish 10 mL for 30 seconds then spit", { locale: "en" }).fhir;
    const thaiProcedure = (seconds: number) => parseSig(
      `กลั้วปาก 10 มล. นาน ${seconds} วินาที แล้วบ้วนทิ้ง`, { locale: "th" }
    ).fhirNext;
    const typedDuration = (value: number) => ({
      actions: expect.arrayContaining([expect.objectContaining({
        args: expect.arrayContaining([expect.objectContaining({ role: "duration", quantity: { value, unit: "s" } })])
      })])
    });
    const wording = "stages[0].administrations[0].patientInstruction";
    const conflict = { ok: false, conflicts: [{ path: "stages[0].administrations[0].instructionGraph",
      reason: "different-meaning", primary: typedDuration(30), other: typedDuration(45) }] };
    const different = { en, th: thaiProcedure(45) };
    expect(combineMultilingualDosages(different)).toMatchObject(conflict);
    expect(combineMultilingualDosages(different, { pairedText: [wording] })).toMatchObject(conflict);

    const equivalent = { en, th: thaiProcedure(30) };
    expect(combineMultilingualDosages(equivalent)).toMatchObject({
      ok: false, conflicts: [{ path: wording, reason: "unpaired-text" }]
    });
    const combined = success(combineMultilingualDosages(equivalent, { pairedText: [wording] }));
    for (const output of [combined.fhir, combined.fhirNext]) {
      const members = importCanonicalCourse(output).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].syntax?.instructionGraph).toMatchObject({ ...typedDuration(30), relations: [{ kind: "then" }] });
    }
  });

  it("keeps qualified PRN text distinct from its finding code", () => {
    const pain = { system: SNOMED, code: "22253000", display: "Pain" };
    const indicated = (text: string): FhirDosage => ({
      ...tablet(), asNeeded: true, asNeededFor: [{ text, coding: [pain] }]
    });
    const en = indicated("Pain while resting");
    const slot = "stages[0].administrations[0].asNeededFor[0]";
    expect(combineMultilingualDosages({ en, th: indicated("ปวดขณะเดิน") })).toMatchObject({
      ok: false, conflicts: [{ path: slot, reason: "unpaired-text", primary: "Pain while resting", other: "ปวดขณะเดิน" }]
    });
    expect(combineMultilingualDosages({ en, th: indicated("ปวด") }, { pairedText: [slot] })).toMatchObject({
      ok: false, conflicts: [{ path: slot, reason: "different-meaning" }]
    });
    const th = fromFhir(indicated("ปวดขณะพัก")).fhirNext;
    const merged = success(combineMultilingualDosages({ en, th }, { pairedText: [slot] }));
    for (const reason of [merged.fhir[0].asNeededFor, merged.fhirNext.step?.[0].component[0].asNeededFor]) {
      expect(reason).toHaveLength(1);
      expect(reason?.[0]).toMatchObject({ text: "Pain while resting", coding: [pain] });
      expect(getPrimitiveTranslation(reason?.[0]._text, "th-TH")).toBe("ปวดขณะพัก");
      expect(getPrimitiveLanguage(reason?.[0]._text)).toBe("en");
    }
    expect(formatSig(merged.fhirNext, "long", { locale: "th-TH" })).toContain("ปวดขณะพัก");
    const regional = success(combineMultilingualDosages({ en, "th-TH": th }, { pairedText: [slot] }));
    const reimported = fromFhir(regional.fhirNext).fhirNext.step?.[0].component[0].asNeededFor?.[0];
    expect(getPrimitiveTranslation(reimported?._text, "th-TH")).toBe("ปวดขณะพัก");
    const stock = success(combineMultilingualDosages({ en: indicated("Pain"), th: indicated("ปวด") }));
    expect(stock.fhir[0].asNeededFor?.[0]._text).toBeUndefined();
    expect(formatSig(stock.fhirNext, "long", { locale: "th-TH" })).toContain("ปวด");
    const parsed = success(combineMultilingualDosages({
      en: parseSig("1 tab po q4h prn pain"), th: parseSig("รับประทานครั้งละ 1 เม็ด ทุก 4 ชั่วโมง เมื่อปวด", { locale: "th" })
    }));
    expect(parsed.fhir[0].asNeededFor).toHaveLength(1);
  });

  it("reports onset as a distinct PRN trigger even with the same symptom coding", () => {
    const reason = { text: "Migraine", coding: [{ system: SNOMED, code: "37796009" }] };
    const onset = { ...reason, extension: [{ url: PRN_TRIGGER_PHASE_EXTENSION_URL, valueCode: "onset" }] };
    const en = { ...tablet(), asNeeded: true, asNeededFor: [onset] };
    const th = fromFhir({ ...tablet(), asNeeded: true, asNeededFor: [reason] }).fhirNext;
    expect(combineMultilingualDosages({ en, th })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].asNeededFor[0].triggerPhase", primary: "onset" }]
    });
  });

  it("requires an explicit pairing for opaque advice even when the dose agrees", () => {
    const clinicalNote = { url: "https://example.org/fhir/StructureDefinition/instruction-note", valueString: "protocol A" };
    const otherNote = { url: "https://example.org/fhir/StructureDefinition/instruction-reference", valueString: "A-14" };
    const th = { ...tablet(), text: simpleThai, additionalInstruction: [{
      text: "ใช้แก้วสีฟ้า", _text: { id: "blue-cup", extension: [clinicalNote] }
    }] };
    const en = { ...tablet(), text: "Take one tablet by mouth twice a day.", additionalInstruction: [{
      text: "Use the blue cup", _text: { extension: [otherNote] }
    }] };
    const snapshot = structuredClone([th, en]);
    const path = "stages[0].administrations[0].additionalInstructions[0]";
    expect(combineMultilingualDosages({ "th-TH": th, "en-US": en })).toMatchObject({
      ok: false, conflicts: [{ path, reason: "unpaired-text", other: "Use the blue cup" }]
    });
    const result = success(combineMultilingualDosages({ "th-TH": th, "en-US": en }, { pairedText: [path] }));
    expect([th, en]).toEqual(snapshot);
    expect(result.fhir[0].additionalInstruction?.[0]._text).toMatchObject({
      id: "blue-cup", extension: expect.arrayContaining([clinicalNote, otherNote])
    });
    expect(getPrimitiveLanguage(result.fhir[0].additionalInstruction?.[0]._text)).toBe("th-th");
    for (const dosage of [result.fhir, result.fhirNext]) {
      expect(formatSig(dosage, "long", { locale: "en-US" })).toContain("Use the blue cup");
      expect(formatSig(dosage, "long", { locale: "en-GB" })).toContain("ใช้แก้วสีฟ้า");
      expect(formatSig(dosage, "long", { locale: "th-TH" })).toContain("ใช้แก้วสีฟ้า");
    }
    expect(combineMultilingualDosages({ th, en: tablet() }, { pairedText: [path] })).toMatchObject({
      ok: false, conflicts: [{ reason: "different-meaning" }]
    });
  });

  it("distinguishes differently coded advice even when text is explicitly paired", () => {
    const advice = (code: string): FhirDosage => ({ ...tablet(), additionalInstruction: [
      { text: "Follow label", coding: [{ system: SNOMED, code }] }
    ] });
    expect(combineMultilingualDosages({ en: advice("419822006"), th: advice("311504000") },
      { pairedText: ["stages[0].administrations[0].additionalInstructions[0]"] })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].additionalInstructions[0]", reason: "different-meaning" }]
    });
  });

  it.each(["Use the blue cup", "ใช้แก้วสีฟ้า"])("retains the alternate primitive ID for %s", text => {
    const original = "Use the blue cup";
    const en = { ...tablet(), additionalInstruction: [{ text: original }] };
    const th = { ...tablet(), additionalInstruction: [{ text, _text: { id: "cup-instruction" } }] };
    const output = success(combineMultilingualDosages({ en, th }, {
      pairedText: ["stages[0].administrations[0].additionalInstructions[0]"]
    }));
    for (const row of [output.fhir[0], output.fhirNext.step?.[0].component[0]]) {
      const advice = row?.additionalInstruction?.[0];
      expect(advice).toMatchObject({ text: original, _text: { id: "cup-instruction" } });
      expect(getPrimitiveTranslation(advice?._text, "th")).toBe(text === original ? undefined : text);
    }
    expect(th.additionalInstruction[0]._text).toEqual({ id: "cup-instruction" });
  });

  it("localizes equivalent coded warnings using the registered terminology", () => {
    const en = parseSig("1 tab po bid avoid alcohol", { locale: "en" });
    const th = parseSig(`${simpleThai} ห้ามดื่มแอลกอฮอล์`, { locale: "th" });
    const result = success(combineMultilingualDosages({ th, en }));
    const advice = result.fhirNext.step?.[0].component[0].additionalInstruction;
    expect(advice?.flatMap(row => row.coding?.map(coding => coding.code) ?? [])).toEqual(["419822006"]);
    expect(formatSig(result.fhirNext, "long", { locale: "th-TH" })).toContain("แอลกอฮอล์");
    expect(formatSig(result.fhirNext, "long", { locale: "en-US" }).match(/avoid alcoholic drinks/gi)).toHaveLength(1);
  });

  it("matches independently supplied registered warning labels without pairing or copying their wording", () => {
    const coding = [{ system: SNOMED, code: "419822006" }];
    const english = "Avoid alcoholic drinks";
    const thai = "หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์";
    const advice = (text: string): FhirDosage => ({ ...tablet(), additionalInstruction: [{ coding, text }] });
    const en = advice(english), th = fromFhir(advice(thai)).fhirNext;
    const combined = success(combineMultilingualDosages({ en, "th-TH": th }));
    for (const rows of [combined.fhir[0].additionalInstruction, combined.fhirNext.step?.[0].component[0].additionalInstruction]) {
      expect(rows).toHaveLength(1);
      expect(rows?.[0]).toMatchObject({ coding, text: english });
      expect(getPrimitiveTranslation(rows?.[0]._text, "th-TH")).toBeUndefined();
    }
    expect(formatSig(combined.fhirNext, "long", { locale: "th-TH" })).toContain(thai);
    const thaiPrimary = success(combineMultilingualDosages({ "th-TH": th, en }));
    expect(thaiPrimary.fhir[0].additionalInstruction?.[0].text).toBe(thai);
    expect(combineMultilingualDosages({ en, "th-TH": advice(`${thai}ขณะขับรถ`) })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].additionalInstructions[0]", reason: "unpaired-text" }]
    });
  });

  it("requires pairing for advice with an explicitly unknown coding system", () => {
    const english = "Avoid alcoholic drinks";
    const thai = "หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์";
    const code = "419822006";
    const coding = [{ code, _system: { extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
    }] } }];
    const advice = (text: string, codings: FhirCoding[] = coding): FhirDosage =>
      ({ ...tablet(), additionalInstruction: [{ coding: codings, text }] });
    const en = advice(english), th = fromFhir(advice(thai)).fhirNext;
    const path = "stages[0].administrations[0].additionalInstructions[0]";
    const inputs = { en, "th-TH": th };
    expect(combineMultilingualDosages(inputs)).toMatchObject({
      ok: false, conflicts: [{ path, reason: "unpaired-text" }]
    });
    const paired = success(combineMultilingualDosages(inputs, { pairedText: [path] }));
    for (const row of [paired.fhir[0], paired.fhirNext.step?.[0].component[0]]) {
      const warning = row?.additionalInstruction?.[0];
      expect(warning?.coding).toEqual(coding);
      expect(getPrimitiveTranslation(warning?._text, "th-TH")).toBe(thai);
    }
    expect(combineMultilingualDosages({ en: advice(english, [{ code }]), th: advice(thai, [{ code }]) }).ok).toBe(true);
  });

  it("keeps authored slowly advice when the requested English locale has no translation", () => {
    const original = "Let the tablet dissolve slowly";
    const regional = "Let the tablet dissolve gradually";
    const base = "Wait for the tablet to dissolve slowly";
    const advice = { text: original, coding: [{ system: SNOMED, code: "419443000" }],
      _text: withPrimitiveTranslation(undefined, "en-US", regional) };
    const translated = { ...advice, _text: withPrimitiveTranslation(advice._text, "en", base) };
    const withAdvice = (instruction: FhirDosage["additionalInstruction"]) => ({ ...tablet(), additionalInstruction: instruction });
    const cases = [
      [withAdvice([translated]), "en-US", regional],
      [withAdvice([translated]), "en-GB", base],
      [withAdvice([advice]), "en-GB", original],
      [withAdvice([{ text: "Slowly", coding: advice.coding }]), "en-US", "Take slowly."]
    ] as const;
    for (const [r5, locale, expected] of cases) {
      for (const dosage of [r5, fromFhir(r5).fhirNext])
        expect(formatSig(dosage, "long", { locale })).toContain(expected);
    }
  });

  it("separates scoped clinical limits and unresolved independent conditions", () => {
    const r5Cap = (value: number): FhirDosage => ({ ...tablet(), maxDosePerAdministration: { value, unit: "tab" } });
    expect(combineMultilingualDosages({ en: r5Cap(1), th: r5Cap(2) })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].limits" }]
    });
    const r6Condition = (valueInteger: number): FhirR6DosageInstruction => ({
      step: [{ component: [{ ...tablet(), condition: [{ code: { text: "Visit number" },
        text: "For a selected visit", operation: "eq", valueInteger }] }] }]
    });
    expect(combineMultilingualDosages({ en: r6Condition(1), fr: r6Condition(2) })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].condition" }]
    });
  });

  it("reports unmatched known modifiers and ambiguous parallel members", () => {
    const limited = { ...tablet(), modifierExtension: [
      { url: "https://example.org/fhir/StructureDefinition/pump-schedule", valueCode: "manual" }
    ] };
    expect(combineMultilingualDosages({ en: limited, th: tablet() })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].modifierExtension", reason: "uncompared-modifier" }]
    });
    const indistinguishable = [{ ...tablet(), sequence: 1 }, { ...tablet(), sequence: 1 }];
    expect(combineMultilingualDosages({ en: indistinguishable, th: indistinguishable })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations", reason: "ambiguous-alignment" }]
    });
  });

  it("keeps authored patient instructions on their primitive fields", () => {
    const en = { ...tablet(), patientInstruction: "Use the blue cup" };
    const th = { ...tablet(), patientInstruction: "ใช้แก้วสีฟ้า" };
    const output = success(combineMultilingualDosages({ en, th }, {
      pairedText: ["stages[0].administrations[0].patientInstruction"]
    }));
    expect(output.fhir[0].patientInstruction).toBe(en.patientInstruction);
    expect(getPrimitiveTranslation(output.fhir[0]._patientInstruction, "th-TH")).toBe(th.patientInstruction);
    expect(formatSig(output.fhirNext, "long", { locale: "th-TH" })).toContain(th.patientInstruction);
  });

  it("retains unrelated wire annotations on their matched owners", () => {
    const doseNote = { url: "https://example.org/fhir/StructureDefinition/dose-source", valueString: "prescriber" };
    const timingNote = { url: "https://example.org/fhir/StructureDefinition/schedule-source", valueString: "clinic" };
    const annotatedTranslation = {
      id: "instruction-fr", url: "http://hl7.org/fhir/StructureDefinition/translation",
      extension: [{ url: "lang", valueCode: "fr" },
        { url: "content", valueMarkdown: "Prendre un comprimé deux fois par jour.\n" }]
    };
    const en = { ...tablet(), text: "Take 1 tablet by mouth twice daily." };
    en.doseAndRate![0].extension = [doseNote];
    const th: FhirR6DosageInstruction = {
      renderedInstruction: simpleThai, _renderedInstruction: { extension: [annotatedTranslation] },
      step: [{ component: [{ ...tablet(), timing: { ...timing(2), extension: [timingNote] } }] }]
    };
    const output = success(combineMultilingualDosages({ en, th }));
    expect(output.fhir[0].doseAndRate?.[0].extension).toContainEqual(doseNote);
    expect(output.fhirNext.step?.[0].component[0].timing?.extension).toContainEqual(timingNote);
    expect(output.fhirNext._renderedInstruction?.extension).toContainEqual(annotatedTranslation);
    expect(supply(output.fhirNext, 1).totalUnits).toBe(2);
    expect(en.timing?.extension).toBeUndefined();
  });
});


describe("review15 multilingual header metadata", () => {
  const translationUrl = "http://hl7.org/fhir/StructureDefinition/translation";
  const french = "Prendre un comprimé deux fois par jour.";
  const spanish = "Tomar un comprimido dos veces al día.";
  const annotation = (locale: string, value: string, id?: string) => ({
    ...(id !== undefined ? { id } : {}),
    url: translationUrl,
    extension: [
      { id: locale + "-lang", url: "lang", valueCode: locale },
      { id: locale + "-content", url: "content", valueString: value,
        _valueString: { id: locale + "-value", extension: [
          { url: "https://example.org/fhir/StructureDefinition/translation-source", valueString: "provided" }
        ] } }
    ]
  });
  const translations = (element: FhirR6PrimitiveElement | undefined, locale: string) =>
    element?.extension?.filter(item => item.url === translationUrl &&
      item.extension?.some(part => part.url === "lang" && part.valueCode === locale)) ?? [];

  it("promotes carried and incoming row translations to annotated markdown only on the course header", () => {
    const carried = annotation("es", spanish, "carried-es"), incoming = annotation("fr", french, "incoming-fr");
    const note = { url: "https://example.org/fhir/StructureDefinition/text-note", valueString: "keep" };
    const en: FhirDosage = { ...tablet(), text: simpleEnglish, _text: { id: "primary-text", extension: [carried, note] } };
    const th: FhirDosage = { ...tablet(), text: simpleThai, _text: { extension: [incoming] } };
    const before = JSON.stringify({ en, th });
    const output = success(combineMultilingualDosages({ en, th }));
    expect(output.fhirNext.renderedInstruction).toBe(simpleEnglish);
    expect(output.fhirNext._renderedInstruction?.id).toBe("primary-text");
    expect(output.fhirNext._renderedInstruction?.extension).toContainEqual(note);
    for (const [locale, value, supplied] of [["es", spanish, carried], ["fr", french, incoming]] as const) {
      const [header] = translations(output.fhirNext._renderedInstruction, locale);
      expect(header.id).toBe(supplied.id);
      expect(header.extension?.find(part => part.url === "lang")).toEqual(supplied.extension[0]);
      expect(header.extension?.find(part => part.url === "content")).toEqual({
        id: locale + "-content", url: "content", valueMarkdown: value,
        _valueMarkdown: { id: locale + "-value", extension: [
          { url: "https://example.org/fhir/StructureDefinition/translation-source", valueString: "provided" }
        ] }
      });
      for (const row of [output.fhir[0], output.fhirNext.step![0].component[0]]) {
        expect(translations(row._text, locale)).toEqual([supplied]);
      }
    }
    expect(supply(output.fhir, 1)).toMatchObject({ totalUnits: 2, unit: "tab" });
    expect(supply(output.fhirNext, 1)).toMatchObject({ totalUnits: 2, unit: "tab" });
    expect(JSON.stringify({ en, th })).toBe(before);
  });

  it.each([false, true])("marks an adopted Thai header before a later locale is merged (third=%s)", third => {
    const en = tablet();
    const th: FhirR6DosageInstruction = { renderedInstruction: simpleThai, step: [{ component: [tablet()] }] };
    const fr: FhirR6DosageInstruction = { renderedInstruction: french, step: [{ component: [tablet()] }] };
    const inputs: Record<string, MultilingualDosageInput> = { en, th };
    if (third) inputs.fr = fr;
    const before = JSON.stringify(inputs);
    const output = success(combineMultilingualDosages(inputs));
    expect(output.primaryLocale).toBe("en");
    expect(output.fhirNext.renderedInstruction).toBe(simpleThai);
    expect(getPrimitiveLanguage(output.fhirNext._renderedInstruction)).toBe("th");
    expect(getPrimitiveTranslation(output.fhirNext._renderedInstruction, "fr")).toBe(third ? french : undefined);
    expect(projectCanonicalCourse(importCanonicalCourse(output.fhir)).fhirNext._renderedInstruction)
      .toEqual(output.fhirNext._renderedInstruction);
    expect(supply(output.fhirNext, 1).totalUnits).toBe(2);
    expect(JSON.stringify(inputs)).toBe(before);
  });

  it.each([undefined, "primary-fr"])("retains a matching translation ID with primary precedence (%s)", primaryId => {
    const en: FhirDosage = { ...tablet(), text: simpleEnglish,
      _text: { extension: [annotation("fr", french, primaryId)] } };
    const th: FhirDosage = { ...tablet(), text: simpleThai,
      _text: { extension: [annotation("fr", french, "incoming-fr")] } };
    const before = JSON.stringify({ en, th });
    const output = success(combineMultilingualDosages({ en, th }));
    for (const element of [output.fhirNext._renderedInstruction, output.fhir[0]._text,
      output.fhirNext.step![0].component[0]._text]) {
      const matches = translations(element, "fr");
      expect(matches).toHaveLength(1);
      expect(matches[0].id).toBe(primaryId ?? "incoming-fr");
      expect(getPrimitiveTranslation(element, "fr")).toBe(french);
    }
    expect(JSON.stringify({ en, th })).toBe(before);
  });

  it("still reports different wording for the same translation locale", () => {
    const en = { ...tablet(), text: simpleEnglish, _text: { extension: [annotation("fr", french)] } };
    const th = { ...tablet(), text: simpleThai,
      _text: { extension: [annotation("fr", "Autre instruction.", "incoming-fr")] } };
    expect(combineMultilingualDosages({ en, th })).toMatchObject({
      ok: false, conflicts: expect.arrayContaining([expect.objectContaining({
        path: "instruction[fr]", reason: "different-translation", primary: french, other: "Autre instruction."
      })])
    });
  });
});

describe("FHIR primitive wording", () => {
  it("retains other annotations and languages and selects exact regional then base advice", () => {
    const note = { url: "https://example.org/fhir/StructureDefinition/text-note", valueString: "original" };
    const original = { id: "note", extension: [note] };
    const base = withPrimitiveTranslation(original, "en", "Use the cup");
    const regional = withPrimitiveTranslation(base, "en-US", "Use the blue cup");
    const element = withPrimitiveLanguage(withPrimitiveTranslation(regional, "th-TH", "ใช้แก้วสีฟ้า"), "th");
    const dose = { ...tablet(), additionalInstruction: [{ text: "ใช้แก้ว", _text: element }] };
    expect(original).toEqual({ id: "note", extension: [note] });
    expect(element.id).toBe("note");
    expect(element.extension?.[0]).toBe(note);
    expect(getPrimitiveLanguage(element)).toBe("th");
    expect(formatSig(dose, "long", { locale: "en-US" })).toContain("Use the blue cup");
    expect(formatSig(dose, "long", { locale: "en-GB" })).toContain("Use the cup");
    expect(formatSig(dose, "long", { locale: "th-TH" })).toContain("ใช้แก้วสีฟ้า");
    expect(formatSig(dose, "long", { locale: "fr" })).toContain("ใช้แก้ว");
    const cleared = withPrimitiveTranslation(element, "en-US", undefined);
    expect(getPrimitiveTranslation(cleared, "en-US")).toBe("Use the cup");
    expect(getPrimitiveTranslation(cleared, "th-TH")).toBe("ใช้แก้วสีฟ้า");
    expect(formatSig(tablet(), "long", { locale: "en-US" })).toBe("Take 1 tablet orally twice daily.");
  });
});

describe("confirmed wording on an otherwise unparsed instruction fragment", () => {
  const inputs = () => ({
    "th-TH": parseSig("1 tab po q4h ใช้แก้วสีฟ้า", { locale: "th-TH" }),
    "en-US": parseSig("1 tab po q4h use the blue cup", { locale: "en-US" })
  });
  const path = "stages[0].administrations[0].instructionGraph.opaqueSpans[0]";
  it.each(["th-TH", "en-US"])("preserves the confirmed fragment with %s primary", primaryLocale => {
    const pair = inputs();
    expect(combineMultilingualDosages(pair, { primaryLocale })).toMatchObject({
      ok: false, conflicts: [{ path, reason: "unpaired-text" }]
    });
    const result = success(combineMultilingualDosages(pair, { primaryLocale, pairedText: [path] }));
    for (const data of [result.fhir, result.fhirNext]) {
      const saved = JSON.parse(JSON.stringify(data));
      expect(hasUntranslatedText(saved, "en-US")).toBe(false);
      expect(hasUntranslatedText(saved, "th-TH")).toBe(false);
      expect(hasUntranslatedText(saved, "fr")).toBe(true);
      const row = Array.isArray(saved) ? saved[0] : saved;
      const en = formatSig(row, "long", { locale: "en" }), th = formatSig(row, "long", { locale: "th" });
      expect(en).toMatch(/blue cup/i);
      expect(en).not.toContain("แก้วสีฟ้า");
      expect(th).toContain("แก้วสีฟ้า");
      expect(th).not.toMatch(/blue cup/i);
    }
    expect(combineMultilingualDosages(pair, { primaryLocale }).ok).toBe(false);
  });
  it.each([["blue", true], ["cup", true], ["blue cup", false]] as const)(
    "checks the remaining opaque wording after translating %s separately", (text, missing) => {
      const { fhir } = success(combineMultilingualDosages(inputs(), { primaryLocale: "en-US", pairedText: [path] }));
      const row = { ...fhir[0], additionalInstruction: [{ text, _text: withPrimitiveTranslation(
        withPrimitiveLanguage(undefined, "en-US"), "th-TH", text === "blue" ? "สีฟ้า" : text === "cup" ? "แก้ว" : "แก้วสีฟ้า"
      ) }] };
      expect(/blue|cup/i.test(formatSig(row, "long", { locale: "th-TH" }))).toBe(missing);
      expect(hasUntranslatedText([row], "th-TH")).toBe(missing);
    }
  );
  it("cannot pair away a missing fragment or a dose mismatch", () => {
    for (const text of ["1 tab po q4h", "2 tab po q4h use the blue cup"]) {
      const result = combineMultilingualDosages({ ...inputs(), "en-US": parseSig(text, { locale: "en-US" }) },
        { pairedText: [path] });
      expect(result.ok).toBe(false);
    }
  });
  it("uses the composer's wording agreement in clinical comparison", () => {
    const { "th-TH": thai, "en-US": blue } = inputs();
    const red = parseSig("1 tab po q4h use the red cup", { locale: "en-US" });
    const locales = { primaryLocale: "en-US", otherLocale: "th-TH" };
    expect(compareDosages(blue, inputs()["en-US"]).status).toBe("equivalent");
    for (const other of [red, thai]) {
      expect(compareDosages(blue, other)).toMatchObject({
        status: "indeterminate", differences: [{ path, reason: "unpaired-text" }]
      });
      expect(areDosagesEquivalent(blue, other)).toBe(false);
    }
    expect(compareDosages(blue, thai, { ...locales, pairedText: [path] }).status).toBe("equivalent");
    expect(compareDosages(blue, red, { mode: "custom", policy: { narrative: "ignore" } }).status).toBe("equivalent");
    expect(compareDosages(blue, parseSig("2 tab po q4h use the red cup", { locale: "en-US" })).status).toBe("different");
    const { fhir } = success(combineMultilingualDosages(inputs(), { primaryLocale: "en-US", pairedText: [path] }));
    expect(compareDosages(fhir, thai, locales).status).toBe("equivalent");
  });
  it.each([["en-US", "R5"], ["en-US", "R6"], ["th-TH", "R5"], ["th-TH", "R6"]] as const)(
    "compares retained %s-primary %s translations in both directions", (primaryLocale, format) => {
      const pair = inputs();
      const { fhir, fhirNext } = success(combineMultilingualDosages(pair, { primaryLocale, pairedText: [path] }));
      const saved = format === "R5" ? fhir : fhirNext;
      const other = pair[primaryLocale === "en-US" ? "th-TH" : "en-US"];
      for (const [a, b] of [[saved, other], [other, saved]] as const) {
        expect(compareDosages(a, b)).toEqual({ status: "equivalent", differences: [] });
        // Explicit locales override the languages retained in the graphs.
        expect(compareDosages(a, b, { primaryLocale: "fr", otherLocale: "fr" })).toMatchObject({
          status: "indeterminate", differences: [{ path, reason: "unpaired-text" }]
        });
      }
      const [text, changed, locale] = primaryLocale === "en-US"
        ? ["แก้วสีฟ้า", "แก้วสีแดง", "th-th"] : ["blue cup", "red cup", "en-us"];
      const conflicting = JSON.parse(JSON.stringify(saved).replaceAll(`"valueString":"${text}"`, `"valueString":"${changed}"`));
      for (const [a, b, primary] of [[saved, conflicting, text], [conflicting, saved, changed]] as const) {
        const result = compareDosages(a, b);
        expect(result.status).toBe("indeterminate");
        expect(result.differences).toContainEqual({ path: `${path}[${locale}]`, primary,
          other: primary === text ? changed : text, reason: "different-translation" });
        expect(areDosagesEquivalent(a, b)).toBe(false);
        expect(compareDosages(a, b, { mode: "custom", policy: { narrative: "ignore", unknownContent: "ignore" } }).status)
          .toBe("equivalent");
        expect(combineMultilingualDosages({ "en-US": a, "th-TH": b }, { pairedText: [path] })).toMatchObject({
          ok: false, conflicts: [{ path: `${path}[${locale}]`, reason: "different-translation" }]
        });
      }
      const fewer = JSON.parse(JSON.stringify(pair[primaryLocale].fhirNext));
      expect(compareDosages(fhirNext, fewer).status).toBe("equivalent");
    }
  );
  const copy = (data: unknown) => JSON.parse(JSON.stringify(data));
  const administration = (data: any) => Array.isArray(data) ? data[0] : data.step[0].component[0];
  const opaqueText = (data: any) => administration(data)
    .extension.find((item: { url: string }) => item.url.endsWith(":medication-instruction-graph"))
    .extension.find((item: { url: string }) => item.url === "opaque")
    .extension.find((item: { url: string }) => item.url === "text");
  it.each(["fhir", "fhirNext"] as const)("renders the confirmed wording beside a weight dose in %s", key => {
    const saved = copy(parseSig("10 mg/kg po q8h use the blue cup", { locale: "en" })[key]);
    expect(hasUntranslatedText(saved, "th")).toBe(true);
    const translated = copy(saved);
    opaqueText(translated)._valueString = withPrimitiveTranslation(undefined, "th", "แก้วสีฟ้า");
    const label = formatSig(translated, "long", { locale: "th" });
    expect(label).toContain("10 mg/kg");
    expect(label).toContain("ทุก 8 ชั่วโมง");
    expect(label).toContain("แก้วสีฟ้า");
    expect(label).not.toMatch(/blue cup|q8h/i);
    expect(hasUntranslatedText(translated, "th")).toBe(false);
  });
  const locales = { primaryLocale: "en-US", otherLocale: "th-TH" } as const;
  const reversed = { primaryLocale: "th-TH", otherLocale: "en-US" } as const;
  it.each(["fhir", "fhirNext"] as const)("rejects a saved %s fragment holding two translations for one locale", key => {
    const saved = success(combineMultilingualDosages(inputs(), { primaryLocale: "en-US", pairedText: [path] }))[key];
    for (const position of ["first", "last"]) {
      const contradictory = copy(saved), element = opaqueText(contradictory)._valueString;
      const other = withPrimitiveTranslation(undefined, "th-TH", "แก้วสีแดง")!.extension!;
      element.extension = position === "first" ? [...other, ...element.extension] : [...element.extension, ...other];
      for (const [a, b] of [[contradictory, saved], [saved, contradictory], [contradictory, contradictory]]) {
        const result = compareDosages(a, b);
        expect(result.status).toBe("indeterminate");
        expect(result.differences.some(item => item.path === `${path}[th-th]` && item.reason === "different-translation")).toBe(true);
      }
      expect(combineMultilingualDosages({ "en-US": contradictory, "th-TH": inputs()["th-TH"] }, { pairedText: [path] }))
        .toMatchObject({ ok: false, conflicts: [{ path: `${path}[th-th]`, reason: "different-translation" }] });
    }
  });
  it.each(["fhir", "fhirNext"] as const)("checks identical wording against a saved %s translation", key => {
    const saved = success(combineMultilingualDosages(inputs(), { primaryLocale: "en-US", pairedText: [path] }))[key];
    const literal = parseSig("1 tab po q4h use the blue cup", { locale: "th-TH" });
    const conflict = { path: `${path}[th-th]`, reason: "different-translation" };
    expect(compareDosages(saved, literal, locales)).toMatchObject({ status: "indeterminate", differences: [conflict] });
    expect(compareDosages(literal, saved, reversed)).toMatchObject({ status: "indeterminate", differences: [conflict] });
    expect(combineMultilingualDosages({ "en-US": saved, "th-TH": literal })).toMatchObject({ ok: false, conflicts: [conflict] });
    // The same language on both sides adds no competing translation.
    expect(compareDosages(saved, inputs()["en-US"]).status).toBe("equivalent");
  });
  it.each([
    ["fhir", "blue cup", "แก้วสีฟ้า"], ["fhir", "use the blue cup", "ใช้แก้วสีฟ้า"],
    ["fhirNext", "blue cup", "แก้วสีฟ้า"], ["fhirNext", "use the blue cup", "ใช้แก้วสีฟ้า"]
  ] as const)("uses agreed %s advice for the fragment inside \"%s\"", (key, english, thai) => {
    const data = (advice: string, translated: boolean) => {
      const pair = inputs(), en = copy(pair["en-US"][key]), th = copy(pair["th-TH"][key]);
      administration(en).additionalInstruction = [{ text: advice,
        ...(translated ? { _text: withPrimitiveTranslation(undefined, "th-TH", thai) } : {}) }];
      administration(th).additionalInstruction = [{ text: thai }];
      return { "en-US": en, "th-TH": th };
    };
    const comparison = { mode: "custom", policy: { unknownContent: "ignore" } } as const;
    const pair = data(english, true);
    expect(compareDosages(pair["en-US"], pair["th-TH"], { ...comparison, ...locales })).toEqual({ status: "equivalent", differences: [] });
    expect(compareDosages(pair["th-TH"], pair["en-US"], { ...comparison, ...reversed })).toEqual({ status: "equivalent", differences: [] });
    const result = success(combineMultilingualDosages(pair));
    for (const saved of [result.fhir, result.fhirNext]) {
      const label = formatSig(Array.isArray(saved) ? saved[0] : saved, "long", { locale: "th" });
      expect(label).toContain("แก้วสีฟ้า");
      expect(label).not.toContain("blue cup");
      expect(hasUntranslatedText(saved, "th")).toBe(false);
    }
    // Agreement on advice located elsewhere, or a contradictory fragment, settles nothing.
    const elsewhere = data("keep upright", true);
    expect(compareDosages(elsewhere["en-US"], elsewhere["th-TH"], { ...comparison, ...locales }))
      .toMatchObject({ status: "indeterminate", differences: [{ path, reason: "unpaired-text" }] });
    const contradictory = copy(pair["en-US"]);
    opaqueText(contradictory)._valueString = withPrimitiveTranslation(undefined, "th-TH", "แก้วสีแดง");
    expect(combineMultilingualDosages({ ...pair, "en-US": contradictory })).toMatchObject({ ok: false, conflicts: [{ path, reason: "unpaired-text" }] });
  });
  const fragmentAdvice = (key: "fhir" | "fhirNext", english: string, thai: string) => {
    const pair = inputs(), en = copy(pair["en-US"][key]), th = copy(pair["th-TH"][key]);
    administration(en).additionalInstruction = [{ text: english, _text: withPrimitiveTranslation(undefined, "th-TH", thai) }];
    administration(th).additionalInstruction = [{ text: thai }];
    return { "en-US": en, "th-TH": th };
  };
  const wordingOnly = { mode: "custom", policy: { unknownContent: "ignore" } } as const;
  it.each([
    ["fhir", "blue cup", "แก้วสีฟ้า"], ["fhir", "use the blue cup", "ใช้แก้วสีฟ้า"],
    ["fhirNext", "blue cup", "แก้วสีฟ้า"], ["fhirNext", "use the blue cup", "ใช้แก้วสีฟ้า"]
  ] as const)("accepts agreed %s advice \"%s\" beside a dosage without an instruction graph", (key, english, thai) => {
    const pair = fragmentAdvice(key, english, thai), row = administration(pair["th-TH"]);
    row.extension = row.extension.filter((item: { url: string }) => !item.url.endsWith(":medication-instruction-graph"));
    if (!row.extension.length) delete row.extension;
    expect(compareDosages(pair["en-US"], pair["th-TH"], { ...wordingOnly, ...locales })).toEqual({ status: "equivalent", differences: [] });
    expect(compareDosages(pair["th-TH"], pair["en-US"], { ...wordingOnly, ...reversed })).toEqual({ status: "equivalent", differences: [] });
    for (const primaryLocale of ["en-US", "th-TH"]) {
      const { fhir } = success(combineMultilingualDosages(pair, { primaryLocale }));
      expect(formatSig(fhir[0], "long", { locale: "th" })).toContain("แก้วสีฟ้า");
      expect(hasUntranslatedText(fhir, "th")).toBe(false);
    }
    // The fragment is unresolved again when the agreed advice does not contain it.
    const uncovered = copy(pair);
    administration(uncovered["en-US"]).additionalInstruction = [{ text: "keep upright", _text: withPrimitiveTranslation(undefined, "th-TH", thai) }];
    expect(combineMultilingualDosages(uncovered)).toMatchObject({ ok: false, conflicts: [{ reason: "unpaired-text", primary: ["blue cup"], other: [] }] });
  });
  it.each(["fhir", "fhirNext"] as const)("carries or rejects other translations of a fragment that is a whole agreed %s row", key => {
    const pair = fragmentAdvice(key, "blue cup", "แก้วสีฟ้า");
    opaqueText(pair["th-TH"])._valueString = withPrimitiveTranslation(undefined, "fr", "tasse bleue");
    const result = success(combineMultilingualDosages(copy(pair)));
    expect(getPrimitiveTranslation(opaqueText(result[key])._valueString, "fr")).toBe("tasse bleue");
    const conflicting = copy(pair);
    opaqueText(conflicting["en-US"])._valueString = withPrimitiveTranslation(undefined, "fr", "tasse rouge");
    const conflict = { path: `${path}[fr]`, reason: "different-translation" };
    expect(compareDosages(conflicting["en-US"], conflicting["th-TH"], { ...wordingOnly, ...locales })).toMatchObject({ status: "indeterminate", differences: [conflict] });
    expect(combineMultilingualDosages(conflicting)).toMatchObject({ ok: false, conflicts: [conflict] });
  });
  it("does not transfer a translation between fragments inside a longer advice row", () => {
    // The Thai fragment includes the verb, so its French wording is not a translation of "blue cup".
    const pair = fragmentAdvice("fhir", "use the blue cup", "ใช้แก้วสีฟ้า");
    const graph = administration(pair["th-TH"]).extension.find((item: { url: string }) => item.url.endsWith(":medication-instruction-graph"));
    const opaque = graph.extension.find((item: { url: string }) => item.url === "opaque").extension;
    opaque.find((item: { url: string }) => item.url === "start").valueInteger -= 3;
    Object.assign(opaqueText(pair["th-TH"]), { valueString: "ใช้แก้วสีฟ้า", _valueString: withPrimitiveTranslation(undefined, "fr", "utiliser la tasse bleue") });
    const { fhir } = success(combineMultilingualDosages(pair));
    expect(getPrimitiveTranslation(opaqueText(fhir)._valueString, "fr")).toBeUndefined();
    expect(hasUntranslatedText(fhir, "fr")).toBe(true);
  });
  it.each(["fhir", "fhirNext"] as const)("checks identical %s wording against the regional fallback a label shows", key => {
    const literal = (locale: string) => copy(parseSig("1 tab po q4h use the blue cup", { locale })[key]);
    const saved = literal("en-US");
    opaqueText(saved)._valueString = withPrimitiveTranslation(undefined, "th", "แก้วสีแดง");
    const conflict = { path: `${path}[th-th]`, reason: "different-translation" };
    expect(compareDosages(saved, literal("th-TH"), { ...wordingOnly, ...locales })).toMatchObject({ status: "indeterminate", differences: [conflict] });
    expect(compareDosages(literal("th-TH"), saved, { ...wordingOnly, ...reversed })).toMatchObject({ status: "indeterminate", differences: [conflict] });
    for (const primaryLocale of ["en-US", "th-TH"])
      expect(combineMultilingualDosages({ "en-US": saved, "th-TH": literal("th-TH") }, { primaryLocale })).toMatchObject({ ok: false, conflicts: [conflict] });
    // A regional spelling beside the same language is not a contradiction.
    const regional = literal("en");
    opaqueText(regional)._valueString = withPrimitiveTranslation(undefined, "en-GB", "sky-blue cup");
    expect(compareDosages(regional, literal("en-US"), { ...wordingOnly, primaryLocale: "en", otherLocale: "en-US" }).status).toBe("equivalent");
  });
  it.each(["fhir", "fhirNext"] as const)("rejects a contradictory later %s translation in any input order", key => {
    const literal = (locale: string) => copy(parseSig("1 tab po q4h use the blue cup", { locale })[key]);
    for (const language of ["th-TH", "th"]) for (const translation of ["แก้วสีแดง", "blue cup"]) {
      const french = literal("fr");
      opaqueText(french)._valueString = withPrimitiveTranslation(undefined, language, translation);
      for (const order of [["en-US", "th-TH", "fr"], ["en-US", "fr", "th-TH"]]) {
        const result = combineMultilingualDosages(Object.fromEntries(order.map(locale =>
          [locale, locale === "fr" ? french : literal(locale)])));
        if (translation === "blue cup") expect(result.ok).toBe(true);
        else expect(result).toMatchObject({ ok: false, conflicts: [{ path: `${path}[th-th]`, reason: "different-translation" }] });
      }
    }
  });
  it.each(["fhir", "fhirNext"] as const)("keeps the %s primary wording on labels in its own language", key => {
    const literal = (locale: string) => copy(parseSig("1 tab po q4h use the blue cup", { locale })[key]);
    const british = literal("en-US");
    opaqueText(british)._valueString = withPrimitiveTranslation(undefined, "en-GB", "red cup");
    expect(compareDosages(british, literal("en"), { ...wordingOnly, primaryLocale: "en-US", otherLocale: "en" }).status).toBe("equivalent");
    const saved = success(combineMultilingualDosages({ "en-US": british, en: literal("en") }));
    for (const locale of ["en", "en-US"]) for (const data of [saved.fhir[0], saved.fhirNext]) {
      expect(formatSig(data, "long", { locale })).toMatch(/blue cup/i);
      expect(formatSig(data, "long", { locale })).not.toMatch(/red cup/i);
    }
    expect(getPrimitiveTranslation(opaqueText(saved[key])._valueString, "en-GB")).toBe("red cup");
  });
  it.each(["fhir", "fhirNext"] as const)("selects the exact regional translation of a %s fragment before a generic one", key => {
    const label = (language: string, translations: Record<string, string>, locale: string) => {
      const data = copy(parseSig("1 tab po q4h use the blue cup", { locale: language })[key]);
      for (const [target, text] of Object.entries(translations))
        opaqueText(data)._valueString = withPrimitiveTranslation(opaqueText(data)._valueString, target, text);
      return formatSig(Array.isArray(data) ? data[0] : data, "long", { locale });
    };
    const thai = { th: "แก้วสีแดง", "th-TH": "แก้วสีฟ้า" }, english = { en: "red cup", "en-GB": "sky cup" };
    expect(label("en-US", thai, "th")).toContain("แก้วสีแดง");
    expect(label("en-US", thai, "th-TH")).toContain("แก้วสีฟ้า");
    expect(label("th-TH", english, "en")).toMatch(/red cup/i);
    expect(label("th-TH", english, "en-GB")).toMatch(/sky cup/i);
  });
  it.each(["fhir", "fhirNext"] as const)("rejects a confirmed %s pair whose translation contradicts the other side", key => {
    const pair = { "en-US": copy(inputs()["en-US"][key]), "th-TH": copy(inputs()["th-TH"][key]) };
    opaqueText(pair["th-TH"])._valueString = withPrimitiveTranslation(undefined, "en", "red cup");
    const conflict = { path: `${path}[en-us]`, reason: "different-translation" };
    const pairedText = [path];
    expect(compareDosages(pair["en-US"], pair["th-TH"], { ...wordingOnly, ...locales, pairedText })).toMatchObject({ status: "indeterminate", differences: [conflict] });
    expect(compareDosages(pair["th-TH"], pair["en-US"], { ...wordingOnly, ...reversed, pairedText })).toMatchObject({ status: "indeterminate", differences: [conflict] });
    for (const primaryLocale of ["en-US", "th-TH"])
      expect(combineMultilingualDosages(pair, { primaryLocale, pairedText })).toMatchObject({ ok: false, conflicts: [conflict] });
    opaqueText(pair["th-TH"])._valueString = withPrimitiveTranslation(undefined, "en", "blue cup");
    const { fhir } = success(combineMultilingualDosages(copy(pair), { pairedText }));
    expect(formatSig(fhir[0], "long", { locale: "en-US" })).toMatch(/blue cup/i);
  });
  it("keeps translation conflicts visible when an advice fragment moves past another fragment", () => {
    const input = (parts: string[], translation: string) => {
      const sourceText = parts.join("; ");
      const graph = buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [],
        opaqueSpans: parts.map(text => ({ text, start: sourceText.indexOf(text), end: sourceText.indexOf(text) + text.length }))
      })!;
      const fields = graph.extension!.filter(item => item.url === "opaque")[parts.indexOf("blue cup")].extension!;
      fields.find(item => item.url === "text")!._valueString = withPrimitiveTranslation(undefined, "fr", translation);
      return [{ ...tablet(), extension: [graph], additionalInstruction: [{ text: "blue cup" }] }];
    };
    const a = input(["blue cup", "keep upright"], "tasse bleue");
    const b = input(["keep upright", "blue cup"], "tasse rouge");
    expect(compareDosages(a, b, wordingOnly)).toMatchObject({ differences: [{ reason: "different-translation" }] });
  });
  // Each part of the source is one unparsed fragment: its text and any translations.
  const fragments = (locale: string, parts: Array<[text: string, translations?: Record<string, string>]>, advice: FhirDosage["additionalInstruction"] = []) => {
    const sourceText = parts.map(([text]) => text).join("; ");
    let end = -2;
    const opaqueSpans = parts.map(([text]) => ({ text, start: end + 2, end: end += 2 + text.length }));
    const graph = buildInstructionGraphExtension({ sourceText, sourceLocale: locale, actions: [], opaqueSpans })!;
    graph.extension!.filter(item => item.url === "opaque").forEach((item, index) => {
      const text = item.extension!.find(field => field.url === "text")!;
      for (const [language, value] of Object.entries(parts[index][1] ?? {}))
        text._valueString = withPrimitiveTranslation(text._valueString, language, value);
    });
    return [{ ...tablet(), extension: [graph], ...(advice.length ? { additionalInstruction: advice } : {}) }];
  };
  const slotAt = (index: number) => path.replace("opaqueSpans[0]", `opaqueSpans[${index}]`);
  const savedFragments = (data: any) => data[0].extension[0].extension.filter((item: { url: string }) => item.url === "opaque")
    .map((item: any) => item.extension.find((field: { url: string }) => field.url === "text"))
    .map((item: any) => [item.valueString, getPrimitiveTranslation(item._valueString, "th"), getPrimitiveTranslation(item._valueString, "fr")]);
  it("offers a pair for confirmation only when the same path then accepts it", () => {
    const englishAdvice = [{ text: "keep upright", _text: withPrimitiveTranslation(undefined, "th", "ตั้งตรง; ห้ามเอียง") }];
    const thaiAdvice = [{ text: "ตั้งตรง; ห้ามเอียง" }], cup: [string, Record<string, string>] = ["แก้วสีฟ้า", { fr: "tasse bleue" }];
    // The Thai advice row holds two fragments and the English row holds one.
    const after = { en: fragments("en", [["blue cup"], ["keep upright"]], englishAdvice),
      th: fragments("th", [cup, ["ตั้งตรง"], ["ห้ามเอียง"]], thaiAdvice) };
    const refused = combineMultilingualDosages(after);
    if (refused.ok) throw new Error("Expected an unconfirmed pair");
    expect(refused.conflicts).toEqual([{ primaryLocale: "en", locale: "th", path, primary: "blue cup", other: "แก้วสีฟ้า", reason: "unpaired-text" }]);
    const pairedText = [refused.conflicts[0].path];
    expect(compareDosages(after.en, after.th, { ...wordingOnly, pairedText })).toEqual({ status: "equivalent", differences: [] });
    expect(savedFragments(success(combineMultilingualDosages(after, { pairedText })).fhir))
      .toEqual([["blue cup", "แก้วสีฟ้า", "tasse bleue"], ["keep upright", undefined, undefined]]);
    // With the split row first, the cups stand at positions 1 and 2. One path cannot name both, so no
    // pair is offered. Confirming position 1 must not bind the English cup to the Thai "do not tilt".
    const before = { en: fragments("en", [["keep upright"], ["blue cup"]], englishAdvice),
      th: fragments("th", [["ตั้งตรง"], ["ห้ามเอียง"], cup], thaiAdvice) };
    const lists = { path: path.slice(0, -3), primary: ["keep upright", "blue cup"], other: ["ตั้งตรง", "ห้ามเอียง", "แก้วสีฟ้า"], reason: "unpaired-text" };
    for (const paired of [[], [slotAt(1)], [slotAt(2)]]) {
      expect(compareDosages(before.en, before.th, { ...wordingOnly, pairedText: paired })).toEqual({ status: "indeterminate", differences: [lists] });
      expect(combineMultilingualDosages(before, { pairedText: paired })).toMatchObject({ ok: false, conflicts: [lists] });
    }
    // Equal counts do not make a fragment of the agreed advice available either.
    const missing = fragments("th", [["ตั้งตรง"], ["ห้ามเอียง", { fr: "ne pas incliner" }]], thaiAdvice);
    for (const paired of [[], [slotAt(1)]]) expect(compareDosages(before.en, missing, { ...wordingOnly, pairedText: paired }))
      .toEqual({ status: "indeterminate", differences: [{ path: slotAt(1), primary: "blue cup", other: undefined, reason: "unpaired-text" }] });
  });
  it("matches identical wording when only one source locates the agreed advice", () => {
    const advice = [{ text: "use the blue cup" }], located = fragments("en", [["use the blue cup"]], advice);
    const element = located[0].extension[0].extension!.find(item => item.url === "opaque")!.extension!;
    element.find(item => item.url === "text")!.valueString = "blue cup";
    element.find(item => item.url === "start")!.valueInteger = 8;
    const short = fragments("en", [["blue cup"]], advice);
    for (const [a, b] of [[located, short], [short, located]])
      expect(compareDosages(a, b, wordingOnly)).toEqual({ status: "equivalent", differences: [] });
  });
  it("matches repeated fragments one to one and checks each occurrence", () => {
    const repeated = (second: string) => fragments("en", [["blue cup", { fr: "tasse bleue" }], ["blue cup", { fr: second }]]);
    expect(compareDosages(repeated("tasse bleue"), repeated("tasse bleue"), wordingOnly).status).toBe("equivalent");
    expect(compareDosages(repeated("tasse bleue"), repeated("tasse rouge"), wordingOnly)).toMatchObject({
      status: "indeterminate", differences: [{ path: `${slotAt(1)}[fr]`, reason: "different-translation" }] });
    for (const [a, b] of [[repeated("tasse bleue"), fragments("en", [["blue cup"]])], [fragments("en", [["blue cup"]]), repeated("tasse bleue")]])
      expect(compareDosages(a, b, wordingOnly)).toMatchObject({ status: "indeterminate", differences: [{ reason: "unpaired-text" }] });
    // Repetition inside one advice row is matched by occurrence as well.
    const row = (second: string) => fragments("en", [["blue cup"], ["blue cup", { fr: second }]], [{ text: "blue cup; blue cup" }]);
    expect(compareDosages(row("tasse bleue"), row("tasse rouge"), wordingOnly)).toMatchObject({ differences: [{ reason: "different-translation" }] });
    // A different number of occurrences is ambiguous there: the advice agrees, but no translation moves.
    const once = fragments("fr", [["tasse"], ["blue cup", { de: "blaue Tasse" }]], [{ text: "tasse; blue cup", _text: withPrimitiveTranslation(undefined, "en", "blue cup; blue cup") }]);
    const merged = success(combineMultilingualDosages({ en: fragments("en", [["blue cup"], ["blue cup"]], [{ text: "blue cup; blue cup" }]), fr: once }));
    expect(JSON.stringify(merged.fhir[0].extension)).not.toContain("blaue Tasse");
  });
  it("matches repeated advice wording by the translations that tell it apart, in either order", () => {
    const cups: Array<[string, Record<string, string>]> = [["blue cup", { th: "แก้วสีฟ้า", fr: "tasse" }], ["blue cup", { th: "ถ้วยสีฟ้า", fr: "gobelet" }]];
    const en = fragments("en", cups, [{ text: "blue cup; blue cup", _text: withPrimitiveTranslation(undefined, "th", "แก้วสีฟ้า; ถ้วยสีฟ้า") }]);
    const th = (second: string) => fragments("th", [["แก้วสีฟ้า", { fr: "tasse", de: "Tasse" }], ["ถ้วยสีฟ้า", { fr: second, de: "Becher" }]],
      [{ text: "แก้วสีฟ้า; ถ้วยสีฟ้า" }]);
    const german = (data: unknown) => [...JSON.stringify(data).matchAll(/Tasse|Becher/g)].map(match => match[0]);
    for (const reversed of [false, true]) {
      const compare = (other: typeof en) => reversed ? compareDosages(other, en, wordingOnly) : compareDosages(en, other, wordingOnly);
      expect(compare(th("verre"))).toMatchObject({ status: "indeterminate", differences: [{ path: `${slotAt(1)}[fr]`, reason: "different-translation" }] });
      expect(compare(th("gobelet"))).toEqual({ status: "equivalent", differences: [] });
      const primaryLocale = reversed ? "th" : "en";
      expect(combineMultilingualDosages({ en, th: th("verre") }, { primaryLocale })).toMatchObject({ ok: false, conflicts: [{ reason: "different-translation" }] });
      const saved = success(combineMultilingualDosages({ en, th: th("gobelet") }, { primaryLocale })).fhir;
      expect(german(saved[0].extension)).toEqual(["Tasse", "Becher"]);
    }
  });
  it("does not pair advice wording that another fragment matches more precisely", () => {
    const thai = "แก้ว; แก้ว", advice = [{ text: "blue cup; mug", _text: withPrimitiveTranslation(undefined, "th", thai) }];
    const en = fragments("en", [["blue cup", { th: "แก้ว" }], ["mug", { th: "แก้ว" }]], advice);
    // Only the mug is identified from both sides, whichever input comes first.
    const partial = fragments("th", [["แก้ว", { en: "mug" }], ["แก้ว"]], [{ text: thai }]);
    const swapped = fragments("th", [["แก้ว", { en: "mug" }], ["แก้ว", { en: "blue cup" }]], [{ text: thai }]);
    for (const th of [partial, swapped]) for (const [a, b] of [[en, th], [th, en]])
      expect(compareDosages(a, b, wordingOnly)).toEqual({ status: "equivalent", differences: [] });
  });
  it("matches reordered fragments only where agreed advice fixes their place", () => {
    const en: Array<[string, Record<string, string>?]> = [["blue cup", { th: "แก้วสีฟ้า" }], ["keep upright", { th: "ตั้งตรง" }]];
    const th: Array<[string, Record<string, string>?]> = [["ตั้งตรง", { fr: "garder droit" }], ["แก้วสีฟ้า", { fr: "tasse bleue" }]];
    expect(compareDosages(fragments("en", en), fragments("th", th), wordingOnly)).toMatchObject({
      status: "indeterminate", differences: [{ path, primary: "blue cup", other: "ตั้งตรง", reason: "unpaired-text" }] });
    const pair = { en: fragments("en", en, [{ text: "blue cup; keep upright", _text: withPrimitiveTranslation(undefined, "th", "ตั้งตรง; แก้วสีฟ้า") }]),
      th: fragments("th", th, [{ text: "ตั้งตรง; แก้วสีฟ้า" }]) };
    expect(compareDosages(pair.en, pair.th, wordingOnly)).toEqual({ status: "equivalent", differences: [] });
    expect(savedFragments(success(combineMultilingualDosages(pair)).fhir))
      .toEqual([["blue cup", "แก้วสีฟ้า", "tasse bleue"], ["keep upright", "ตั้งตรง", "garder droit"]]);
  });
  it("matches advice located by only one source in either direction", () => {
    const advice = [{ text: "blue cup; keep upright" }];
    const a = fragments("en", [["keep upright"], ["blue cup"]], advice);
    const b = fragments("en", [["blue cup"], ["keep upright"], ["blue cup"]], advice);
    for (const [left, right] of [[a, b], [b, a]])
      expect(compareDosages(left, right, wordingOnly)).toEqual({ status: "equivalent", differences: [] });
    const reordered = fragments("en", [["blue cup"], ["keep upright"]]), other = fragments("en", [["keep upright"], ["blue cup"]]);
    expect(compareDosages(reordered, other, wordingOnly)).toMatchObject({ differences: [{ reason: "unpaired-text" }] });
  });
  it("requires a fragment to agree with the complete advice row that replaces it", () => {
    const row = (french: string) => [{ text: "blue cup", _text: withPrimitiveTranslation(
      withPrimitiveTranslation(undefined, "th", "แก้วสีฟ้า"), "fr", french) }];
    const th = fragments("th", [["แก้วสีฟ้า", { fr: "tasse bleue" }]], [{ text: "แก้วสีฟ้า" }]);
    for (const [french, agrees] of [["tasse rouge", false], ["tasse bleue", true]] as const) {
      const en = fragments("en", [["blue cup"]], row(french));
      for (const [a, b] of [[en, th], [th, en]]) expect(compareDosages(a, b, wordingOnly)).toMatchObject(agrees
        ? { status: "equivalent" } : { status: "indeterminate", differences: [{ reason: "different-translation" }] });
      for (const primaryLocale of ["en", "th"]) expect(combineMultilingualDosages({ en, th }, { primaryLocale })).toMatchObject(agrees
        ? { ok: true } : { ok: false, conflicts: [{ reason: "different-translation" }] });
    }
  });
  it.each([["tasse rouge", false], ["tasse bleue", true]] as const)("checks a row and its fragment translated by two other inputs (%s)", (french, ok) => {
    const translated = (values: Record<string, string>) => Object.entries(values).reduce<FhirR6PrimitiveElement | undefined>(
      (element, [locale, value]) => withPrimitiveTranslation(element, locale, value), undefined);
    const local = { th: "แก้วสีฟ้า", es: "taza azul" };
    const en = fragments("en", [["blue cup", local]], [{ text: "blue cup", _text: translated(local) }]);
    const th = fragments("th", [[local.th]], [{ text: local.th, _text: translated({ fr: french }) }]);
    const es = fragments("es", [[local.es, { fr: "tasse bleue" }]], [{ text: local.es }]);
    for (const inputs of [{ en, th, es }, { en, es, th }]) {
      const result = combineMultilingualDosages(inputs, { primaryLocale: "en" });
      expect(result).toMatchObject(ok ? { ok } : { ok, conflicts: [{ reason: "different-translation" }] });
    }
  });
  it.each(["fhir", "fhirNext"] as const)("audits %s patient wording covered by several fragments", key => {
    for (const [second, untranslated] of [[{ th: "ใช้แก้วสีฟ้า" }, false], [undefined, true]] as const) {
      const [data] = fragments("en", [["Keep upright", { th: "ตั้งตรง" }], ["Use the blue cup", second]]);
      const sourceText = data.extension![0].extension!.find(item => item.url === "sourceText")!.valueString!;
      for (const [patientInstruction, expected] of [[sourceText, untranslated], [sourceText + "; keep dry", true]] as const) {
        const course = projectCanonicalCourse(importCanonicalCourse({ ...data, patientInstruction }));
        expect(hasUntranslatedText(course[key], "th")).toBe(expected);
      }
    }
  });
  it("does not report patient wording that the label prints as a translated fragment", () => {
    const [data] = fragments("en", [["blue cup", { th: "แก้วสีฟ้า" }]]);
    for (const [patientInstruction, untranslated] of [["blue cup", false], ["keep dry", true], ["blue cup, keep dry", true]] as const) {
      const r5 = { ...data, patientInstruction };
      for (const input of [r5, projectCanonicalCourse(importCanonicalCourse(r5)).fhirNext]) {
        expect(hasUntranslatedText(input, "th")).toBe(untranslated);
        expect(hasUntranslatedText(input, "fr")).toBe(true);
        expect(formatSig(input, "long", { locale: "th" }).toLowerCase().includes(patientInstruction)).toBe(untranslated);
      }
    }
  });
  it.each(["additionalInstruction", "patientInstruction"] as const)("reports a regional %s conflict that a label would show", field => {
    const dosage = (locale: string, text: string, target: string, value: string) => {
      const _text = withPrimitiveTranslation(undefined, target, value);
      const data = fragments(locale, [["123"]])[0];
      return [field === "patientInstruction" ? { ...data, patientInstruction: text, _patientInstruction: _text }
        : { ...data, additionalInstruction: [{ text, _text }] }];
    };
    const en = dosage("en-US", "keep upright", "th-TH", "ตั้งตรง");
    for (const [text, status] of [["lie down", "indeterminate"], ["keep upright", "equivalent"]]) {
      const th = dosage("th-TH", "ตั้งตรง", "en", text);
      for (const [a, b] of [[en, th], [th, en]]) expect(compareDosages(a, b, wordingOnly).status).toBe(status);
    }
  });
  it("does not credit a complete advice translation suppressed by the primary action", () => {
    const text = "Take 1 tablet; use the blue cup";
    const graph = buildInstructionGraphExtension({ sourceText: text, sourceLocale: "en-US",
      actions: parseInstructionActions("Take 1 tablet"), primaryAdministrationSpan: { start: 0, end: 13 },
      primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
      opaqueSpans: [{ start: 15, end: text.length, text: text.slice(15) }]
    })!;
    const row = { ...tablet(), extension: [graph], additionalInstruction: [{ text,
      _text: withPrimitiveTranslation(undefined, "th", "รับประทาน 1 เม็ด ใช้แก้วสีฟ้า") }] };
    // Independently supplied graphs can identify the primary only by its span.
    const inferred = copy(row);
    inferred.extension[0].extension = inferred.extension[0].extension.filter((item: { url: string }) => item.url !== "primaryOwnership");
    for (const data of [row, inferred]) {
      expect(formatSig(data, "long", { locale: "th" })).toContain("blue cup");
      expect(hasUntranslatedText([data], "th")).toBe(true);
    }
  });
  it("credits translated advice only when the label prints it", () => {
    const text = "Do not drive; use the blue cup";
    const graph = buildInstructionGraphExtension({ sourceText: text, sourceLocale: "en", actions: parseInstructionActions("Do not drive"),
      opaqueSpans: [{ start: 14, end: text.length, text: text.slice(14) }] })!;
    const drive = { text: "Do not drive", _text: withPrimitiveTranslation(undefined, "th", "ห้ามขับรถ") };
    const whole = { text, _text: withPrimitiveTranslation(undefined, "th", "ห้ามขับรถ ใช้แก้วสีฟ้า") };
    // The first row owns the action. A longer row after it is not printed, so the cup stays English.
    for (const [additionalInstruction, missing] of [[[drive, whole], true], [[drive], true], [[whole, drive], false], [[whole], false]] as const) {
      const row = { ...tablet(), extension: [graph], additionalInstruction: [...additionalInstruction] };
      expect(formatSig(row, "long", { locale: "th" }).includes("blue cup")).toBe(missing);
      expect(hasUntranslatedText([row], "th")).toBe(missing);
    }
  });
  it("keeps wording in the language its source states when supplied under a broader tag", () => {
    const en = fragments("en-US", [["blue cup"]]);
    const th = (us: string) => fragments("th", [["แก้วสีฟ้า", { en: "blue cup", "en-US": us }]]);
    for (const primaryLocale of ["en", "th"]) {
      expect(combineMultilingualDosages({ en, th: th("red cup") }, { primaryLocale })).toMatchObject({ ok: false, conflicts: [{ path }] });
      const { fhir, fhirNext } = success(combineMultilingualDosages({ en, th: th("blue cup") }, { primaryLocale }));
      for (const data of [fhir, fhirNext]) {
        expect(formatSig(data, "long", { locale: "en-US" })).toContain("Blue cup");
        expect(formatSig(data, "long", { locale: "th" })).toContain("แก้วสีฟ้า");
      }
    }
    expect(compareDosages(en, th("red cup"), { ...wordingOnly, primaryLocale: "en", otherLocale: "th" }).status).toBe("indeterminate");
  });
  it("never matches a fragment by the absence of a translation", () => {
    const row = "undefined; keep upright", thai = "ใช้แก้ว; ตั้งตรง";
    const advice = [{ text: row, _text: withPrimitiveTranslation(undefined, "th", thai) }];
    const en = fragments("en", [["undefined"], ["keep upright"]], advice);
    const th = [{ ...tablet(), additionalInstruction: [{ text: thai }], extension: [buildInstructionGraphExtension({ sourceText: thai, sourceLocale: "th", actions: [],
      opaqueSpans: [{ start: 0, end: 7, text: thai.slice(0, 7) }] })!] }];
    const output = success(combineMultilingualDosages({ en, th }));
    expect(savedFragments(output.fhir)).toEqual([["undefined", undefined, undefined], ["keep upright", undefined, undefined]]);
  });
  it("reports unparsed text beside timing advice folded into the dose", () => {
    const text = "at bedtime", coding = [{ system: SNOMED, code: "21029003" }];
    const row = (code?: typeof coding) => ({ ...fragments("en", [[text]], [{ ...(code ? { coding: code } : {}), text,
      _text: withPrimitiveTranslation(undefined, "th", "นอน") }])[0], timing: timing(1) });
    // The coded row becomes part of the dose, so the source text is still printed.
    for (const [data, missing] of [[row(coding), true], [row(), false]] as const) {
      expect(formatSig(data, "long", { locale: "th" }).includes(text)).toBe(missing);
      expect(hasUntranslatedText([data], "th")).toBe(missing);
    }
  });
  it("reports unparsed text beside advice folded into the administration in either language", () => {
    const cream = (source: string, text: string, target: string, translation: string, code: string) => ({
      ...fragments(source, [[text]], [{ coding: [{ system: SNOMED, code }], text, _text: withPrimitiveTranslation(undefined, target, translation) }])[0],
      route: { coding: [{ system: SNOMED, code: "6064005" }] }, doseAndRate: undefined });
    const cases = [["en", "Apply thinly", "th", "ทาบางๆ", "420162004"], ["th", "ทาบางๆ", "en", "Apply thinly", "420162004"]] as const;
    for (const [source, text, target, translation, code] of cases) {
      const data = cream(source, text, target, translation, code);
      const printed = formatSig(data, "long", { locale: target }).toLowerCase().includes(text.toLowerCase());
      expect(printed).toBe(true);
      expect(hasUntranslatedText([data], target)).toBe(true);
      expect(hasUntranslatedText([data], source)).toBe(false);
    }
  });
  it("reports unparsed text the label still prints beside translated patient text", () => {
    const cup = "Use the blue cup", whole = `Keep upright. ${cup}`;
    const advice = [{ text: "Keep upright", _text: withPrimitiveTranslation(undefined, "th", "ตั้งตรง") }];
    const cases: Array<[Parameters<typeof fragments>[1], typeof advice, string, boolean]> = [
      [[[cup]], [], cup, true],
      // The advice replaces one part of the unparsed text and the rest is still printed.
      [[[whole]], advice, `Note: ${whole}`, true],
      [[[cup, { th: "ใช้แก้วสีฟ้า" }]], [], cup, false]
    ];
    for (const [parts, rows, patientInstruction, missing] of cases) {
      const data = { ...fragments("en", parts, rows)[0], patientInstruction,
        _patientInstruction: withPrimitiveTranslation(undefined, "th", "คำแนะนำผู้ป่วย") };
      expect(formatSig(data, "long", { locale: "th" }).includes(cup)).toBe(missing);
      expect(hasUntranslatedText([data], "th")).toBe(missing);
    }
  });
  it("reports a fragment in another language than its instructions by its own language", () => {
    const row = (source: string, text: string, own?: string, translations: Record<string, string> = {}) => {
      const [data] = fragments(source, [[text, translations]]);
      const field = data.extension[0].extension!.find(item => item.url === "opaque")!.extension!.find(item => item.url === "text")!;
      if (own) field._valueString = withPrimitiveLanguage(field._valueString, own);
      return data;
    };
    const french = "tasse bleue", thai = "แก้วสีฟ้า", english = "blue cup";
    const cases: Array<[ReturnType<typeof row>, string, string, boolean]> = [
      [row("en", english), "en", english, false],
      [row("en", english, "en"), "en", english, false],
      [row("en", french, "fr"), "en", french, true],
      [row("en", french, "fr", { th: thai }), "en", french, true],
      [row("en", french, "fr", { th: thai }), "th", thai, false],
      [row("en", french, "fr", { en: english }), "en", english, false],
      [row("th", english, "en"), "th", english, true]
    ];
    for (const [data, locale, shown, missing] of cases) {
      expect(formatSig(data, "long", { locale }).toLowerCase()).toContain(shown);
      expect(hasUntranslatedText([data], locale)).toBe(missing);
    }
  });
  it("keeps a fragment's own language when advice replaces part of it", () => {
    const text = "Tenir droit. Utiliser la tasse bleue", rest = "tasse bleue";
    const row = (own?: string) => {
      const [data] = fragments(own ? "en" : "fr", [[text, { en: "whole translation" }]], [{ text: "Tenir droit",
        _text: withPrimitiveTranslation(undefined, "en", "Keep upright") }]);
      const field = data.extension[0].extension!.find(item => item.url === "opaque")!.extension!.find(item => item.url === "text")!;
      if (own) field._valueString = withPrimitiveLanguage(field._valueString, own);
      return data;
    };
    for (const data of [row("fr"), row()]) {
      const label = formatSig(data, "long", { locale: "en" });
      expect(label).toContain("Keep upright");
      expect(label).toContain(rest);
      expect(label).not.toContain("whole translation");
      expect(hasUntranslatedText([data], "en")).toBe(true);
    }
  });
  it("does not apply a confirmed position to a fragment that agreed advice matches elsewhere", () => {
    const same = "BLUE-CUP", english = "keep upright", thai = "ตั้งตรง";
    const en = fragments("en", [[same], [english]], [{ text: same },
      { text: english, _text: withPrimitiveTranslation(undefined, "th", thai) }]);
    const advice = [{ text: same }, { text: thai }];
    const combine = (th: ReturnType<typeof fragments>) =>
      success(combineMultilingualDosages({ en, th }, { pairedText: [slotAt(0)] })).fhir;
    // Position 0 holds other wording in the moved source, so its confirmation covers nothing.
    const moved = combine(fragments("th", [[thai], [same]], advice));
    expect(savedFragments(moved)).toEqual([[same, undefined, undefined], [english, thai, undefined]]);
    expect(hasUntranslatedText(moved, "th")).toBe(true);
    const confirmed = combine(fragments("th", [[same], [thai]], advice));
    expect(savedFragments(confirmed)).toEqual([[same, same, undefined], [english, thai, undefined]]);
    expect(hasUntranslatedText(confirmed, "th")).toBe(false);
  });
  it("applies a confirmed position only in the source whose fragments it paired", () => {
    const same = "BLUE-CUP", advice = [{ text: "BLUE-CUP" }];
    // Only the English and Thai wording locate the advice row; French matches through the advice alone.
    const fr = fragments("fr", [[same]], advice);
    const source = fr[0].extension[0].extension!.find(item => item.url === "sourceText")!;
    source.valueString += " / " + same;
    const saved = success(combineMultilingualDosages({ en: fragments("en", [[same]], advice), th: fragments("th", [[same]], advice), fr },
      { pairedText: [path] })).fhir;
    expect(savedFragments(saved)).toEqual([[same, same, undefined]]);
    expect(hasUntranslatedText(saved, "th")).toBe(false);
    expect(hasUntranslatedText(saved, "fr")).toBe(true);
  });
  it("keeps each repeated entry's own translations when saving confirmed wording", () => {
    const en = fragments("en", [["blue cup", { fr: "tasse bleue" }], ["blue cup", { fr: "gobelet bleu" }]]);
    const [first, second] = en[0].extension[0].extension!.filter(item => item.url === "opaque");
    // Both entries name the same source range.
    for (const field of ["start", "end"])
      second.extension!.find(item => item.url === field)!.valueInteger = first.extension!.find(item => item.url === field)!.valueInteger;
    const before = structuredClone(en), th = fragments("th", [["แก้วสีฟ้า"], ["แก้วสีฟ้า"]]);
    const saved = success(combineMultilingualDosages({ en, th }, { pairedText: [path, slotAt(1)] })).fhir;
    expect(savedFragments(saved)).toEqual([["blue cup", "แก้วสีฟ้า", "tasse bleue"], ["blue cup", "แก้วสีฟ้า", "gobelet bleu"]]);
    expect(en).toEqual(before);
  });
  it("compares stock advice alike in either order when its text states a language", () => {
    const coding = [{ system: SNOMED, code: "419822006" }];
    const en = [{ ...tablet(), additionalInstruction: [{ coding, text: "Avoid alcoholic drinks", _text: withPrimitiveTranslation(undefined, "th", "ห้ามดื่มสุรา") }] }];
    const th = [{ ...tablet(), additionalInstruction: [{ coding, text: "หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์", _text: withPrimitiveLanguage(undefined, "th") }] }];
    expect(compareDosages(en, th, { ...wordingOnly, primaryLocale: "en", otherLocale: "th" })).toEqual({ status: "equivalent", differences: [] });
    expect(compareDosages(th, en, { ...wordingOnly, primaryLocale: "th", otherLocale: "en" })).toEqual({ status: "equivalent", differences: [] });
  });
  it("reports a clinical difference ahead of conflicting translations", () => {
    const row = (translation: string, code: string, conflictIn: "patient" | "advice") => [{ ...tablet(),
      patientInstruction: "Use the blue cup", ...(conflictIn === "patient" ? { _patientInstruction: withPrimitiveTranslation(undefined, "fr", translation) } : {}),
      additionalInstruction: [{ text: "keep upright", ...(conflictIn === "advice" ? { _text: withPrimitiveTranslation(undefined, "fr", translation) } : {}) },
        { coding: [{ system: SNOMED, code }], text: "advice" }] }];
    for (const place of ["patient", "advice"] as const) {
      expect(compareDosages(row("bleu", "419822006", place), row("rouge", "311504000", place)))
        .toMatchObject({ status: "different", differences: [{ reason: "different-meaning" }] });
      expect(compareDosages(row("bleu", "419822006", place), row("rouge", "419822006", place)))
        .toMatchObject({ status: "indeterminate", differences: [{ reason: "different-translation" }] });
    }
  });
  it("compares supplied translations of stock advice as composition does", () => {
    const coding = [{ system: SNOMED, code: "419822006" }];
    const advice = (text: string, locale: string, translation: string) => [{ ...tablet(),
      additionalInstruction: [{ coding, text, _text: withPrimitiveTranslation(undefined, locale, translation) }] }];
    const options = { ...wordingOnly, primaryLocale: "en", otherLocale: "th" };
    const th = advice("หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์", "fr", "Évitez l'alcool");
    const conflicting = advice("Avoid alcoholic drinks", "fr", "Autre texte");
    expect(compareDosages(conflicting, th, options)).toMatchObject({ status: "indeterminate", differences: [{ reason: "different-translation" }] });
    expect(combineMultilingualDosages({ en: conflicting, th })).toMatchObject({ ok: false, conflicts: [{ reason: "different-translation" }] });
    // The code already settles the label languages, so other Thai wording for it is no conflict.
    const variant = advice("Avoid alcoholic drinks", "th", "ห้ามดื่มสุรา");
    expect(compareDosages(variant, th, options)).toEqual({ status: "equivalent", differences: [] });
    success(combineMultilingualDosages({ en: variant, th }));
  });
  it("settles an unparsed fragment inside agreed stock advice", () => {
    const coding = [{ system: SNOMED, code: "419822006" }];
    const en = fragments("en", [["Avoid alcoholic drinks"]], [{ coding, text: "Avoid alcoholic drinks" }]);
    const th = [{ ...tablet(), additionalInstruction: [{ coding, text: "หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์" }] }];
    expect(compareDosages(en, th, { ...wordingOnly, primaryLocale: "en", otherLocale: "th" })).toEqual({ status: "equivalent", differences: [] });
    expect(compareDosages(th, en, { ...wordingOnly, primaryLocale: "th", otherLocale: "en" })).toEqual({ status: "equivalent", differences: [] });
    success(combineMultilingualDosages({ en, th }));
    // A fragment outside that advice is still unresolved.
    const extra = fragments("en", [["Avoid alcoholic drinks"], ["blue cup"]], [{ coding, text: "Avoid alcoholic drinks" }]);
    expect(combineMultilingualDosages({ en: extra, th })).toMatchObject({ ok: false, conflicts: [{ reason: "unpaired-text" }] });
  });
  it("keeps the translation of an intact fragment beside unrelated translated advice", () => {
    const parts = ["Keep upright. ", "Use the blue cup."], sourceText = parts.join("");
    const graph = buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [],
      opaqueSpans: [{ text: parts[1], start: parts[0].length, end: sourceText.length }] })!;
    graph.extension!.find(item => item.url === "opaque")!.extension!.find(item => item.url === "text")!._valueString =
      withPrimitiveTranslation(undefined, "th", "ใช้แก้วสีฟ้า");
    const row = { ...tablet(), extension: [graph], additionalInstruction: [
      { text: "Keep upright", _text: withPrimitiveTranslation(undefined, "th", "ตั้งตรง") }] };
    const label = formatSig(row, "long", { locale: "th" });
    expect(label).toContain("ใช้แก้วสีฟ้า");
    expect(label).toContain("ตั้งตรง");
    expect(label).not.toContain("blue cup");
    expect(hasUntranslatedText([row], "th")).toBe(false);
  });
  it("keeps authored wording in an unnormalized retained source locale", () => {
    const row = copy(inputs()["en-US"].fhir[0]);
    row.extension.find((item: { url: string }) => item.url.endsWith(":medication-instruction-graph"))
      .extension.find((item: { url: string }) => item.url === "sourceLocale").valueCode = "en-US";
    opaqueText([row])._valueString = withPrimitiveTranslation(undefined, "en", "sky cup");
    expect(formatSig(row, "long", { locale: "en-US" })).toMatch(/blue cup/i);
    expect(formatSig(row, "long", { locale: "en" })).toMatch(/sky cup/i);
  });
  it.each(["fhir", "fhirNext"] as const)("does not prove %s agreement with wording the label would not show", key => {
    const literal = (locale: string, text: string) => copy(parseSig(`1 tab po q4h use the ${text}`, { locale })[key]);
    const primary = literal("en-US", "blue cup"), other = literal("en", "red cup");
    opaqueText(primary)._valueString = withPrimitiveTranslation(undefined, "en-GB", "red cup");
    const tags = { ...wordingOnly, primaryLocale: "en-US", otherLocale: "en" };
    expect(compareDosages(primary, other, tags)).toMatchObject({ status: "indeterminate", differences: [{ path, reason: "unpaired-text" }] });
    expect(compareDosages(other, primary, { ...tags, primaryLocale: "en", otherLocale: "en-US" }).status).toBe("indeterminate");
    expect(areDosagesEquivalent(primary, other, tags)).toBe(false);
  });
  it.each(["fhir", "fhirNext"] as const)("leaves competing related %s translations unresolved in either order", key => {
    const variant = (locale: string, target: string, text: string) => {
      const data = copy(parseSig("1 tab po q4h use the blue cup", { locale })[key]);
      opaqueText(data)._valueString = withPrimitiveTranslation(undefined, target, text);
      return data;
    };
    const en = copy(inputs()["en-US"][key]);
    const fr = variant("fr", "th-TH", "แก้วสีฟ้า"), de = variant("de", "th-Latn", "kaeo si fa");
    for (const rest of [{ fr, de }, { de, fr }]) {
      const { fhir } = success(combineMultilingualDosages({ "en-US": en, ...rest }));
      expect(formatSig(fhir[0], "long", { locale: "th" })).toContain("blue cup");
      expect(hasUntranslatedText(fhir, "th")).toBe(true);
      expect(formatSig(fhir[0], "long", { locale: "th-TH" })).toContain("แก้วสีฟ้า");
      expect(hasUntranslatedText(fhir, "th-TH")).toBe(false);
    }
  });
  it.each(["fhir", "fhirNext"] as const)("checks other translations of an agreed %s patient instruction", key => {
    const input = (french: string) => {
      const en = copy(inputs()["en-US"][key]), th = copy(inputs()["th-TH"][key]);
      opaqueText(en)._valueString = withPrimitiveTranslation(undefined, "th", "แก้วสีฟ้า");
      Object.assign(administration(en), { patientInstruction: "keep upright", _patientInstruction:
        withPrimitiveTranslation(withPrimitiveTranslation(undefined, "th", "ตั้งตรง"), "fr", "garder droit") });
      Object.assign(administration(th), { patientInstruction: "ตั้งตรง", _patientInstruction: withPrimitiveTranslation(undefined, "fr", french) });
      return [en, th];
    };
    const [en, th] = input("garder droit"), [a, b] = input("coucher");
    expect(compareDosages(en, th, wordingOnly)).toEqual({ status: "equivalent", differences: [] });
    const conflict = { path: "stages[0].administrations[0].patientInstruction[fr]", reason: "different-translation" };
    expect(compareDosages(a, b, wordingOnly)).toMatchObject({ status: "indeterminate", differences: [conflict] });
    expect(compareDosages(b, a, wordingOnly)).toMatchObject({ status: "indeterminate", differences: [conflict] });
  });
  it.each(["fhir", "fhirNext"] as const)("keeps exact %s wording independent of region and input order", key => {
    const en = copy(inputs()["en-US"][key]);
    const generic = parseSig("1 tab po q4h use the sky cup", { locale: "en" })[key];
    const pairedText = [path];
    const result = success(combineMultilingualDosages({ "en-US": en, en: generic }, { pairedText }));
    for (const row of [result.fhir[0], result.fhirNext]) {
      expect(formatSig(row, "long", { locale: "en" })).toMatch(/sky cup/i);
      expect(formatSig(row, "long", { locale: "en-US" })).toMatch(/blue cup/i);
    }
    const fr = copy(parseSig("1 tab po q4h use the blue cup", { locale: "fr" })[key]);
    opaqueText(fr)._valueString = withPrimitiveTranslation(undefined, "th", "แก้ว");
    const th = inputs()["th-TH"][key];
    for (const variants of [{ fr, "th-TH": th }, { "th-TH": th, fr }]) {
      const merged = success(combineMultilingualDosages({ "en-US": en, ...variants }, { pairedText }));
      expect(formatSig(merged.fhir[0], "long", { locale: "th-TH" })).toContain("แก้วสีฟ้า");
    }
    opaqueText(en)._valueString = withPrimitiveTranslation(undefined, "en-GB", "sky cup");
    expect(formatSig(Array.isArray(en) ? en[0] : en, "long", { locale: "en" })).toMatch(/blue cup/i);
  });
  it.each([
    ["th", "th-TH", "รับประทานครั้งละ 1 เม็ด ทุก 4 ชั่วโมง ใช้", "แก้วสีฟ้า", "แก้วฟ้าใส"],
    ["en", "en-GB", "1 tab po q4h; ", "blue cup", "sky cup"]
  ])("shows confirmed regional wording in %s roundtrip labels", (source, region, sig, original, regional) => {
    const pairedText = [path, "stages[0].administrations[0].additionalInstructions[0]"];
    const [a, b] = [original, regional].map(cup => copy(parseSig(sig + cup, { locale: source }).fhir));
    const { fhir } = success(combineMultilingualDosages({ [source]: a, [region]: b }, { pairedText }));
    for (const row of [fhir[0], copy(fhir[0])]) {
      const options = { locale: region, realizationMode: "roundtrip" } as const;
      for (const label of [formatSig(row, "long", options), fromFhirDosage(row, options).longText]) {
        expect(label.toLowerCase()).toContain(regional);
        expect(label.toLowerCase()).not.toContain(original);
      }
      expect(formatSig(row, "long", { ...options, locale: source })).toBe(sig + original);
    }
  });
  it.each(["fhir", "fhirNext"] as const)("keeps the dose and cadence beside confirmed regional %s wording in roundtrip labels", key => {
    const pairedText = [path, ...["additionalInstructions[0]", "patientInstruction"].map(row => `stages[0].administrations[0].${row}`)];
    for (const action of ["Swallow 1 tablet whole", "Dissolve 1 tablet in water"]) {
      const [a, b] = ["blue", "sky"].map(cup => copy(parseSig(`${action} twice daily; ${cup} cup`, { locale: "en" })[key]));
      const { fhir, fhirNext } = success(combineMultilingualDosages({ en: a, "en-GB": b }, { pairedText }));
      for (const input of [fhir[0], fhir, fhirNext]) {
        const label = formatSig(input, "long", { locale: "en-GB", realizationMode: "roundtrip" });
        expect(label).toMatch(new RegExp(`^${action}\\b[^.]* twice daily\\.`));
        expect(label).toMatch(/sky cup/i);
        expect(label).not.toMatch(/blue cup/i);
      }
    }
  });
  it.each(["fhir", "fhirNext"] as const)("does not let a confirmed %s position equate two texts in one language", key => {
    // Both rows state en-US as their source language, so the "en" key holds en-US text too.
    const [blue, sky] = ["blue", "sky"].map(cup => JSON.parse(JSON.stringify(parseSig(`1 tab po q4h use the ${cup} cup`, { locale: "en" })[key])
      .replace(/("sourceLocale","valueCode":)"en"/g, '$1"en-US"')) as MultilingualDosageInput);
    const conflict = { path: `${path}[en-us]`, primary: "blue cup", other: "sky cup", reason: "different-translation" };
    const pairedText = [path], annotated = copy(blue);
    opaqueText(annotated)._valueString = withPrimitiveTranslation(undefined, "fr", "tasse bleue");
    for (const left of [blue, annotated]) {
      expect(compareDosages(left, sky, { ...wordingOnly, primaryLocale: "en-US", otherLocale: "en", pairedText }))
        .toMatchObject({ status: "indeterminate", differences: [conflict] });
      expect(combineMultilingualDosages({ "en-US": left, en: sky }, { pairedText })).toMatchObject({ ok: false, conflicts: [conflict] });
    }
    expect(compareDosages(blue, copy(blue), { ...wordingOnly, pairedText }).status).toBe("equivalent");
  });
  it.each(["fhir", "fhirNext"] as const)("checks other translations on agreed %s advice", key => {
    const pair = fragmentAdvice(key, "blue cup", "แก้วสีฟ้า");
    for (const [lang, text] of [["en-US", "tasse bleue"], ["th-TH", "tasse rouge"]] as const) {
      const row = administration(pair[lang]).additionalInstruction[0];
      row._text = withPrimitiveTranslation(row._text, "fr", text);
    }
    expect(compareDosages(pair["en-US"], pair["th-TH"], wordingOnly).status).not.toBe("equivalent");
  });
  it.each(["fhir", "fhirNext"] as const)("checks both languages of identical %s wording in either order", key => {
    const literal = (locale: string, target: string, translation: string) => {
      const data = copy(parseSig("1 tab po q4h use the blue cup", { locale })[key]);
      opaqueText(data)._valueString = withPrimitiveTranslation(undefined, target, translation);
      return data;
    };
    const en = literal("en-US", "th-TH", "blue cup"), th = literal("th-TH", "en", "red cup");
    const conflict = { path: `${path}[en-us]`, reason: "different-translation" };
    expect(compareDosages(en, th, { ...wordingOnly, ...locales })).toMatchObject({ status: "indeterminate", differences: [conflict] });
    expect(compareDosages(th, en, { ...wordingOnly, ...reversed })).toMatchObject({ status: "indeterminate", differences: [conflict] });
    for (const primaryLocale of ["en-US", "th-TH"])
      expect(combineMultilingualDosages({ "en-US": en, "th-TH": th }, { primaryLocale })).toMatchObject({ ok: false, conflicts: [conflict] });
  });
  it.each(["fhir", "fhirNext"] as const)("uses the retained languages for %s advice and patient instructions", key => {
    const base = () => {
      const en = copy(inputs()["en-US"][key]), th = copy(inputs()["th-TH"][key]);
      opaqueText(en)._valueString = withPrimitiveTranslation(undefined, "th", "แก้วสีฟ้า");
      return { en, th };
    };
    const translated = withPrimitiveTranslation(undefined, "th", "ตั้งตรง");
    const advice = base(), patient = base();
    administration(advice.en).additionalInstruction = [{ text: "keep upright", _text: translated }];
    administration(advice.th).additionalInstruction = [{ text: "ตั้งตรง" }];
    Object.assign(administration(patient.en), { patientInstruction: "keep upright", _patientInstruction: translated });
    administration(patient.th).patientInstruction = "ตั้งตรง";
    for (const { en, th } of [advice, patient]) {
      expect(compareDosages(en, th, wordingOnly)).toEqual({ status: "equivalent", differences: [] });
      expect(compareDosages(th, en, wordingOnly)).toEqual({ status: "equivalent", differences: [] });
      expect(compareDosages(en, th, { ...wordingOnly, primaryLocale: "fr", otherLocale: "fr" }).status).toBe("indeterminate");
    }
  });
  it.each(["fhir", "fhirNext"] as const)("audits a %s advice row repeated by an instruction graph without actions", key => {
    const data = copy(inputs()["en-US"][key]);
    opaqueText(data)._valueString = withPrimitiveTranslation(undefined, "th", "แก้วสีฟ้า");
    administration(data).additionalInstruction = [{ text: "blue cup" }];
    const missing = copy(data), unrelated = copy(data);
    expect(formatSig(Array.isArray(data) ? data[0] : data, "long", { locale: "th" })).not.toContain("blue cup");
    expect(hasUntranslatedText(data, "th")).toBe(false);
    delete opaqueText(missing)._valueString;
    expect(hasUntranslatedText(missing, "th")).toBe(true);
    administration(unrelated).additionalInstruction = [{ text: "keep upright" }];
    expect(hasUntranslatedText(unrelated, "th")).toBe(true);
  });
  it("does not certify unconfirmed identical wording as a translation", () => {
    const pair = { "en-US": inputs()["en-US"], "th-TH": parseSig("1 tab po q4h use the blue cup", { locale: "th-TH" }) };
    expect(hasUntranslatedText(success(combineMultilingualDosages(pair)).fhir, "th-TH")).toBe(true);
    expect(hasUntranslatedText(success(combineMultilingualDosages(pair, { pairedText: [path] })).fhir, "th-TH")).toBe(false);
  });
  it.each(["R5", "R6"])("audits opaque wording repeated by an untranslated %s advice row", format => {
    const english = parseSig("1 tab po q4h use the blue cup. Do not drive", { locale: "en-US" });
    // The rest of this label is localized; only the repeated phrase is not.
    const { fhir, fhirNext } = success(combineMultilingualDosages({
      "en-US": english, "th-TH": parseSig("1 tab po q4h ใช้แก้วสีฟ้า. ห้ามขับรถ", { locale: "th-TH" })
    }, { pairedText: [path] }));
    const saved = JSON.parse(JSON.stringify(format === "R5" ? fhir : fhirNext));
    const row = format === "R5" ? saved[0] : saved.step[0].component[0];
    const graph = row.extension.find((item: { url: string }) => item.url.endsWith(":medication-instruction-graph"));
    const text = graph.extension.find((item: { url: string }) => item.url === "opaque")
      .extension.find((item: { url: string }) => item.url === "text");
    const label = () => formatSig(format === "R5" ? row : saved, "long", { locale: "th-TH" });
    const translation = text._valueString;
    row.additionalInstruction.push({ text: "blue cup" });
    expect(label()).not.toContain("blue cup");
    expect(hasUntranslatedText(saved, "th-TH")).toBe(false);
    delete text._valueString;
    const missing = JSON.parse(JSON.stringify(saved));
    expect(formatSig(format === "R5" ? missing[0] : missing, "long", { locale: "th-TH" })).toContain("blue cup");
    expect(hasUntranslatedText(missing, "th-TH")).toBe(true);
    const translated = JSON.parse(JSON.stringify(saved));
    (format === "R5" ? translated[0] : translated.step[0].component[0]).additionalInstruction.at(-1)._text = translation;
    expect(formatSig(format === "R5" ? translated[0] : translated, "long", { locale: "th-TH" })).not.toContain("blue cup");
    expect(hasUntranslatedText(translated, "th-TH")).toBe(false);
  });
});
