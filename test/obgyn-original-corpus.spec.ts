import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages, hasUntranslatedText } from "../src";
import { corpus } from "./obgyn-original-corpus.fixture";

describe("complete original clinical instruction corpus", () => {
  it.each(corpus)("retains the complete original %s across native and fresh wire views", (_name, source) => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const inputs = [
      parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)
    ];
    const expected = {
      en: formatSig(inputs[0], "long", { locale: "en", realizationMode: "normalized" }),
      th: formatSig(inputs[0], "long", { locale: "th", realizationMode: "normalized" })
    };
    expect(expected.en.length).toBeGreaterThan(0);
    expect(expected.th).toMatch(/[ก-๙]/u);
    if (_name === "vaginal candidiasis" || _name === "GSM English") {
      expect(expected.en).toContain("Do not take by mouth");
      expect(expected.en).not.toMatch(/Do not take[.;]/u);
    }
    for (const input of inputs) {
      const before = JSON.stringify(input);
      expect(importCanonicalCourse(input).instruction).toBe(source);
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(expected[locale]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

// Independently expected patient wording for the already supported registered
// condition and medication-activity vocabulary, across fresh public views.
describe("known registered clinical condition wording", () => {
  it.each([true, false])("keeps a complete configured procedural condition ahead of onset morphology (coded=%s)", coded => {
    for (const source of ["1 tab po daily, stop if rash develops",
      "1 tab po daily; stop if rash develops and swelling persists"]) {
      const parsed = parseSig(source, { symptomMap: {
        "rash develops": {
          text: "Configured eruption",
          ...(coded ? { coding: { system: "urn:example:conditions", code: "configured-onset" } } : {}),
          i18n: { th: "ผื่นตามนิยามเฉพาะ" }
        }
      } });
      for (const view of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
        structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(view);
        const condition = course.stages.flatMap(stage => stage.administrations)
          .flatMap(row => row.syntax?.instructionGraph?.relations ?? []).find(row => row.kind === "if")?.condition;
        const selected = condition && "operator" in condition ? condition.operands[0] : condition;
        expect(selected).toMatchObject({ normalized: "Configured eruption", i18n: { th: "ผื่นตามนิยามเฉพาะ" } });
        if (coded) expect(selected).toMatchObject({
          coding: { system: "urn:example:conditions", code: "configured-onset" }
        });
        else expect(selected && !("operator" in selected) ? selected.coding : undefined).toBeUndefined();
        expect(selected && !("operator" in selected) ? selected.aspect : undefined).toBeUndefined();
        expect(selected && !("operator" in selected)
          ? selected.components?.some(component => component.coding?.code === "130965009") ?? false : false).toBe(false);
        if (source.includes(" and ")) expect(condition).toMatchObject({
          operator: "all", operands: [{ normalized: "Configured eruption" }, {
            text: "swelling persists", normalized: "Edema", aspect: "persists",
            coding: { system: "http://snomed.info/sct", code: "267038008" }
          }]
        });
        expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("ผื่นตามนิยามเฉพาะ");
        if (source.includes(" and "))
          expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("ยังมีอาการบวม");
        if (source.includes(" and ")) {
          const thai = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
          expect.soft(thai).toMatch(/หยุดใช้[^.;\n]*(?:ถ้า|หาก)ผื่นตามนิยามเฉพาะ\s*และ\s*ยังมีอาการบวม/u);
          expect.soft(thai).not.toMatch(/ผื่นตามนิยามเฉพาะ\s*หรือ\s*ยังมีอาการบวม/u);
        }
        expect(course.instruction).toBe(source);
      }
    }
  });

  it.each([
    {
      source: "If you are pregnant or suspect pregnancy, consult your doctor before taking the medication",
      en: "If you are pregnant or suspect pregnancy, consult your doctor before taking medication.",
      th: "ถ้าตั้งครรภ์ หรือ สงสัยว่าตั้งครรภ์ให้ปรึกษาแพทย์ของคุณก่อนการรับประทานยา."
    },
    {
      source: "1 tab po daily, stop if rash develops",
      en: "Take 1 tablet orally once daily; then stop if rash develops.",
      th: "รับประทานครั้งละ 1 เม็ด วันละครั้ง จากนั้นหยุดใช้ถ้าrash develops."
    }
  ])("realizes the known condition without a mixed-language fragment: $source", ({ source, en, th }) => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const view of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(view), course = importCanonicalCourse(view);
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
      if (source === "1 tab po daily, stop if rash develops")
        expect(hasUntranslatedText(view, "th")).toBe(true);
      expect(course.instruction).toBe(source);
      expect(course.stages.flatMap(stage => stage.administrations).every(row => row.predicate === undefined)).toBe(true);
      expect(JSON.stringify(view)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


// Exact owner-reported preparation siblings; quantities and action ownership
// are independently asserted beside natural target-language wording.
describe("known registered preparation and device wording", () => {
  it.each([
    { source: "1 drop OU bid; wait 5 minutes between different eye drops", frequency: 2,
      en: "Wait 5 minutes between different eye drops", th: "รอ 5 นาที ระหว่างการหยอดยาตาต่างชนิด", action: "wait" },
    { source: "1 drop OU qid; remove contact lenses before use and reinsert after 15 minutes", frequency: 4,
      en: "Remove contact lenses before use and reinsert after 15 minutes", th: "เอาคอนแทคเลนส์ออกก่อนใช้", action: "reinsert" }
  ])("localizes complete known concepts with their original typed measures: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    const seen = new Map<string, string>();
    for (const view of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(view), course = importCanonicalCourse(view);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(1);
      const row = administrations[0];
      expect(row.amounts).toHaveLength(1);
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(row.targetCount).toBe(2);
      expect(row.doseAllocation).toBe("per-target");
      expect(row.schedule?.recurrence).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      const actions = row.syntax?.instructionGraph?.actions ?? [];
      const selected = actions.find(action => action.predicate.lemma === fixture.action);
      expect(selected).toBeDefined();
      if (fixture.action === "wait") {
        expect(selected?.args).toContainEqual(expect.objectContaining({ role: "duration", quantity: { value: 5, unit: "min" } }));
        expect(selected?.args).toContainEqual(expect.objectContaining({ role: "activity", conceptId: "different-eye-drop-administration" }));
      } else {
        expect(selected?.args).toContainEqual(expect.objectContaining({ role: "time", relation: "after", quantity: { value: 15, unit: "min" } }));
        expect(selected?.args.some(argument => argument.role === "duration")).toBe(false);
        expect(actions.find(action => action.predicate.lemma === "remove")?.args).toContainEqual(
          expect.objectContaining({ role: "activity", conceptId: "use", relation: "before" }));
      }
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(view, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(fixture[locale]);
        if (locale === "th") {
          expect(text).not.toMatch(/different|eye drops|contact lenses|use|reinsert|minutes/iu);
          if (fixture.action === "reinsert") expect(text).toMatch(/ใส่กลับ\s*หลัง\s*15\s*นาที/u);
        } else if (fixture.action === "reinsert") expect(text).not.toContain("reinsert for");
        if (seen.has(locale)) expect(text).toBe(seen.get(locale));
        else seen.set(locale, text);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(view)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
