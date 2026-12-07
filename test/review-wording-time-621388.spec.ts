import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, calculateTotalUnits, formatSig,
  importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse,
  toDosageDetails, toFhirR5Dosages, withPrimitiveTranslation,
  type AdviceFrame, type FhirDosage, type FhirR6DosageInstruction
} from "../src/index";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { resolveBodySitePhrase } from "../src/body-site-grammar";
import { getLocalizedCanonicalPrnReasonText } from "../src/prn";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
const wireViews = (row: FhirDosage) => [importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([fresh(row)]))];
const r6Views = (input: FhirR6DosageInstruction) =>
  [importCanonicalCourse(fresh(input)), fresh(toFhirR5Dosages(fresh(input))), fresh(input)];

describe("FULL621388 measured Time and selected wording precedence", () => {
  it.each(["both eyes", "bilateral eyes"])("keeps a registered Thai nominal's complete English determiner: %s", english => {
    const source = "Apply to ตาคู่", options = { siteCodeMap: {
      "ตาคู่": { text: "ตาคู่", coding: { system: "http://snomed.info/sct", code: "40638003" },
        administrationTargetCount: 2, i18n: { en: english, th: "ตาทั้งสองข้าง" } }
    } };
    const savedOptions = structuredClone(options), selected = resolveBodySitePhrase("ตาคู่", options.siteCodeMap);
    expect(selected?.englishObjectText).toBe(english);
    expect(selected?.coding?.code).toBe("40638003");
    const parsed = parseSig(source, options), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.target?.coding).toContainEqual(expect.objectContaining({ code: "40638003" }));
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).not.toContain("the " + english);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(input === parsed.meta.canonical.course ? "ตาทั้งสองข้าง" : "ตาคู่");
      expect(course.instruction).toBe(source);
      expect(nextDueDoses(input, query)).toEqual([]); expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(savedOptions); expect(parsed).toStrictEqual(saved);
  });

  it.each([
    ["wound", "Wound itching", undefined, "คันแผล"],
    ["explicit", "Wound itching", "คันแผลตามที่คลินิกระบุ", "คันแผลตามที่คลินิกระบุ"],
    ["fallback", undefined, undefined, "อาการคันตามที่ระบุ"]
  ] as const)("keeps complete selected PRN wording before a broad Coding display: %s", (_id, text, translated, expected) => {
    const reason = { ...(text ? { text } : {}),
      ...(translated ? { _text: withPrimitiveTranslation(undefined, "th", translated) } : {}),
      coding: [{ system: "http://snomed.info/sct", code: "418363000", display: "อาการคันตามที่ระบุ" }] };
    const selectedReason = { ...(text ? { text } : {}), ...(translated ? { i18n: { th: translated } } : {}), coding: reason.coding[0] };
    const selectedBefore = structuredClone(selectedReason);
    expect(getLocalizedCanonicalPrnReasonText(selectedReason, undefined, "th")).toBe(expected);
    expect(selectedReason).toStrictEqual(selectedBefore);
    const row: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true, asNeededFor: [reason]
    }] }] };
    for (const input of r6Views(row)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).toBe(true); expect(member.schedule).toBeUndefined();
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain(expected);
      const projected = projectCanonicalCourse(course).fhirNext.step![0].component[0].asNeededFor![0];
      if (text) expect(projected.text).toBe(text);
      expect(projected.coding![0]).toMatchObject(reason.coding[0]);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    ["inherited", { locale: "en", i18n: { inherit: "th" } }, "th"],
    ["explicit", { locale: "th", i18n: { inherit: "en", locale: "en" } }, "en"],
    ["regional", { locale: "th-TH" }, "th"]
  ] as const)("uses the actual short-rendering locale for PRN wording: %s", (_id, options, expectedLocale) => {
    const row: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      asNeededFor: [{ text: "Pain", _text: withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "Pain"), "th", "ปวด"),
        coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }] }]
    }] }] };
    const savedOptions = structuredClone(options);
    for (const input of r6Views(row)) {
      const before = structuredClone(input);
      expect(formatSig(input, "short", { ...options, realizationMode: "normalized" }))
        .toBe(formatSig(input, "short", { locale: expectedLocale, realizationMode: "normalized" }));
      expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(savedOptions);
  });
});
