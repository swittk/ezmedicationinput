import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, EventTiming, FhirPeriodUnit, RouteCode,
  parseSig, parseSigAsync, formatSig, formatSigBatch, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse,
  calculateTotalUnits, nextDueDoses, buildInstructionGraphExtension, parseInstructionGraphExtension,
  realizeInstructionGraph, type CanonicalInstructionGraph, type FhirR6Dosage,
  type FhirR6DosageInstruction, type ParseOptions
} from "../src/index";
import { resolveBodySitePhrase } from "../src/body-site-grammar";
import { parseClauseState } from "../src/parser";
import { applyPrnReasonCoding, applyPrnReasonCodingAsync } from "../src/prn-reason-coding";
import { parseInstructionActions } from "../src/parser";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { buildBodySiteSpatialRelationExtension, parseBodySiteSpatialRelationExtension, sameBodySiteSpatialRelation } from "../src/body-site-spatial";
import { registerSigLocalization, resolveSigLocalization } from "../src/i18n";
import { buildTranslationPrimitiveElement, getPrimitiveTranslation } from "../src/fhir-translations";
import {
  ADMINISTRATION_OFFSET_EXTENSION_URL, DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, TIMING_OFFSET_MIN_EXTENSION_URL, TIMING_OFFSET_MAX_EXTENSION_URL,
  TIMING_ACTIVITY_WINDOW_EXTENSION_URL, TIMING_CLOCK_WINDOW_EXTENSION_URL
} from "../src/fhir";

import { DOSAGE_EXCLUDED_DATES_R5_URL, DOSAGE_EXCLUDED_WEEKDAYS_R5_URL } from "../src/dosage-course";

const SNOMED = "http://snomed.info/sct";
const GTS = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
const oral = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
const wire = (component: FhirR6Dosage, count?: number): FhirR6DosageInstruction => ({
  step: [{ ...(count === undefined ? {} : { count }), component: [component] }]
});
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (source: FhirR6DosageInstruction) => {
  const native = importCanonicalCourse(source);
  const projected = projectCanonicalCourse(native);
  return [source, native, fresh(projected.fhir), fresh(projected.fhirNext)];
};
const normalized = (input: Parameters<typeof formatSig>[0], locale = "en", style: "short" | "long" = "long") =>
  formatSig(input, style, { locale, realizationMode: "normalized" });

describe("registered anatomy wording and focus", () => {
  it.each(["treatment area", "application area"])("retains an uncoded custom display modifier for %s", head => {
    const map = { [head]: { text: head + " only" } };
    const site = resolveBodySitePhrase(head, map)!;
    expect(site.displayText).toBe(head + " only");
    expect(site.features).toMatchObject({ kind: "nominal", text: head + " only" });
    expect(site.coding).toBeUndefined();
    expect(site.spatialRelation).toBeUndefined();
  });

  it("uses a custom focus display in a complete administration", () => {
    const parsed = parseSig("Apply 1 g to treatment area", {
      siteCodeMap: { "treatment area": { text: "treatment area only" } }
    });
    expect(parsed.meta.canonical.clauses[0].site?.text).toBe("treatment area only");
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "g" });
  });

  it("keeps the independent partitive relation when the complete head has focus", () => {
    const site = resolveBodySitePhrase("back of hand only")!;
    expect(site.displayText).toBe("back of hand only");
    expect(site.spatialRelation).toMatchObject({
      relationText: "back", targetText: "hand", sourceText: "back of hand only"
    });
  });

  it.each([
    ["OD", "right eye", "ตาขวา", "1290032005"],
    ["OS", "left eye", "ตาซ้าย", "1290031003"],
    ["OU", "both eyes", "ตาทั้งสองข้าง", "40638003"]
  ])("retains absorbed focus in %s translated site metadata", (abbreviation, site, thai, code) => {
    for (const focus of ["", " only"]) {
      const parsed = parseSig("Instill 1 drop " + abbreviation + focus + " BID");
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause.site).toMatchObject({
        text: site + focus, coding: { code }, i18n: { th: thai + (focus ? "เท่านั้น" : "") }
      });
      expect(clause.dose).toMatchObject({ value: 1, unit: "drop" });
      expect(clause.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const projected = projectCanonicalCourse(parsed.meta.canonical.course!, { locale: "th" });
      expect(getPrimitiveTranslation(projected.fhir[0].site?._text, "th"))
        .toBe(thai + (focus ? "เท่านั้น" : ""));
      expect(normalized(projected.fhirNext, "th")).toContain(abbreviation === "OU"
        ? (focus ? "เฉพาะ" : "") + "ตาข้างละ"
        : thai + (focus ? "เท่านั้น" : ""));
    }
  });

  it.each([
    ["ต้นแขน", "40983000"], ["ต้นแขนทั้งหมด", "302538001"],
    ["ต้นแขนซ้าย", "368208006"], ["ต้นแขนขวา", "368209003"]
  ])("recognizes the existing Thai upper-arm name %s", (site, code) => {
    const parsed = parseSig("ทา 1 กรัม ที่" + site + " วันละครั้ง", { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.site?.coding?.code).toBe(code);
    expect(clause.dose).toMatchObject({ value: 1, unit: "g" });
    expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(normalized(parsed.fhirNext, "th")).toContain(site);
  });
});

describe("typed dose and timing localization", () => {
  it("dispatches a labelled same-unit range without a target scope to the registered formatter", () => {
    const range = { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } };
    const source = wire({ doseAndRate: [{
      type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "calculated" }] },
      doseRange: range
    }] });
    const original = resolveSigLocalization("en")!;
    const calls: Array<{ dose: unknown; scope: unknown }> = [];
    try {
      registerSigLocalization({ ...original, formatDose: (dose, style, scope) => {
        calls.push({ dose, scope });
        return "REGISTERED[" + original.formatDose!(dose, style, scope) + "]";
      } });
      for (const input of views(source)) {
        expect(normalized(input)).toContain("Calculated dose: REGISTERED[1 to 2 tablets]");
        expect(normalized(input, "th")).toContain("1 ถึง 2 เม็ด");
      }
      expect(calls).toEqual(Array.from({ length: 4 }, () => ({
        dose: { range: { low: 1, high: 2 }, unit: "tab" }, scope: undefined
      })));
    } finally { registerSigLocalization(original); }
    expect(projectCanonicalCourse(importCanonicalCourse(source)).fhirNext.step[0].component[0].doseAndRate?.[0].doseRange)
      .toEqual(range);
  });

  it.each([
    { name: "scalar spray", allocation: "per-target", amount: { doseQuantity: { value: 1, unit: "spray" } },
      short: "1 spray (each nostril)", long: "1 spray (each nostril)", perTarget: true },
    { name: "spray range", allocation: "per-target", amount: { doseRange: {
      low: { value: 1, unit: "spray" }, high: { value: 2, unit: "spray" }
    } }, short: "1-2 spray (each nostril)", long: "1 to 2 sprays (each nostril)", perTarget: true },
    { name: "metric total", amount: { doseQuantity: { value: 1, unit: "mg" } },
      short: "1 mg", long: "1 mg", perTarget: false }
  ])("retains native dose scope when the override declines a labelled $name", fixture => {
    const doseAndRate = [{
      type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "calculated" }] },
      ...fixture.amount
    }];
    const source = wire({ doseAndRate, site: { concept: { text: "both nostrils" } },
      ...(fixture.allocation ? { modifierExtension: [{
        url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: fixture.allocation
      }] } : {}) });
    const saved = fresh(source);
    const calls: Array<{ dose: unknown; scope: unknown }> = [];
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale: "en", realizationMode: "normalized", i18n: {
          formatDose: (dose, _style, scope) => { calls.push({ dose, scope }); return undefined; }
        } });
        expect(text).toContain("Calculated dose: " + fixture[style]);
        expect(text.includes("each nostril")).toBe(fixture.perTarget);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].doseAndRate)
        .toEqual(doseAndRate);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(calls).toHaveLength(8);
    for (const call of calls) {
      if (fixture.perTarget) expect(call.scope).toMatchObject({ targetCount: 2 });
      else expect(call.scope).toBeUndefined();
    }
    const thai = formatSig(source, "long", { locale: "th", realizationMode: "normalized",
      i18n: { formatDose: () => undefined } });
    expect(thai.includes("รูจมูกข้างละ")).toBe(fixture.perTarget);
    expect(source).toEqual(saved);
  });

  it.each([
    ["TID", 1, 4, 1, undefined, "1 to 4 times daily", 3],
    ["BID", 1, 3, 1, undefined, "1 to 3 times daily", 2],
    ["QID", 2, 5, 1, undefined, "2 to 5 times daily", 4],
    ["Q8H", 1, 4, 1, undefined, "1 to 4 times daily", 3],
    ["QOD", 1, undefined, 1, 3, "every 1 to 3 days", 0.5]
  ] as const)("discloses %s once without replacing the authored range", (code, frequency, frequencyMax, period, periodMax, wording, daily) => {
    const timing = { code: { coding: [{ system: GTS, code }] }, repeat: {
      frequency, frequencyMax, period, periodMax, periodUnit: FhirPeriodUnit.Day
    } };
    const source = wire({ ...oral, timing });
    for (const input of views(source)) {
      for (const locale of ["en", "th"]) {
        for (const style of ["short", "long"] as const) {
          const text = normalized(input, locale, style);
          expect(text.split(code)).toHaveLength(2);
          if (locale === "en" && style === "long") expect(text).toContain(wording);
        }
      }
      const current = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing!;
      expect(current.code?.coding).toEqual(timing.code.coding);
      expect(current.repeat).toEqual(fresh(timing.repeat));
    }
    const options = {
      orderedAt: new Date("2026-01-01T00:00:00Z"), from: new Date("2026-01-01T00:00:00Z"), timeZone: "UTC"
    };
    if (daily >= 1) {
      const due = nextDueDoses(source, { ...options, limit: daily + 1 });
      expect(due.filter(time => Date.parse(time) < Date.parse("2026-01-02T00:00:00Z"))).toHaveLength(daily);
      if (code === "Q8H") expect(due.map(time => new Date(time).toISOString())).toEqual([
        "2026-01-01T00:00:00.000Z", "2026-01-01T08:00:00.000Z",
        "2026-01-01T16:00:00.000Z", "2026-01-02T00:00:00.000Z"
      ]);
      // Supply deliberately retains the authored maximum, independently of
      // the concrete cadence chosen for due doses.
      expect(calculateTotalUnits({ dosage: source, ...options,
        durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: frequencyMax, unit: "tab", quantityKind: "maximum" });
    } else {
      expect(nextDueDoses(source, { ...options, limit: 3 }).map(time => time.slice(0, 10)))
        .toEqual(["2026-01-01", "2026-01-03", "2026-01-05"]);
      expect(calculateTotalUnits({ dosage: source, ...options,
        durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "maximum" });
    }
  });

  it.each([
    ["AM", EventTiming.Morning, "morning", "เช้า"],
    ["PM", EventTiming.Afternoon, "afternoon", "บ่าย"]
  ] as const)("retains daily %s cadence beside a shifted daypart", (code, when, english, thai) => {
    for (const offset of [
      { offset: 30 },
      { extension: [
        { url: TIMING_OFFSET_MIN_EXTENSION_URL, valueDecimal: 15 },
        { url: TIMING_OFFSET_MAX_EXTENSION_URL, valueDecimal: 45 }
      ] }
    ]) {
      const timing = { code: { coding: [{ system: GTS, code }] }, repeat: { when: [when], ...offset } };
      const source = wire({ ...oral, timing });
      const snapshot = fresh(source);
      for (const input of views(source)) {
        expect(normalized(input)).toContain("daily");
        expect(normalized(input)).toContain(english);
        expect(normalized(input, "en", "short")).toContain("QD");
        for (const style of ["short", "long"] as const) {
          expect(normalized(input, "th", style)).toContain("วันละครั้ง");
          expect(normalized(input, "th", style)).toContain(thai);
        }
        const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext;
        expect(projected.step[0].component[0].timing).toEqual(timing);
      }
      expect(source).toEqual(snapshot);
    }
  });

  it("keeps shifted BED as an anchor without adding a daily cadence", () => {
    const source = wire({ ...oral, timing: { code: { coding: [{ system: GTS, code: "BED" }] },
      repeat: { when: [EventTiming["Before Sleep"]], offset: 30 } } });
    for (const input of views(source)) {
      expect(normalized(input)).toContain("30 minutes before bedtime");
      expect(normalized(input)).not.toContain("daily");
      expect(normalized(input, "en", "short")).not.toContain("QD");
      expect(normalized(input, "th")).not.toContain("วันละครั้ง");
    }
  });

  it.each([
    ["Q1H", 1, true, true], ["Q2H", 2, true, true], ["Q3H", 3, true, true],
    ["Q4H", 4, true, true], ["Q6H", 6, true, true], ["Q8H", 8, true, true],
    ["Q8H", 8, true, false], ["Q8H", 8, false, true]
  ] as const)("retains exact %s spacing with equal bounds (%s, %s, %s)", (code, hours, frequencyBound, periodBound) => {
    const repeat = { frequency: 24 / hours, period: 1, periodUnit: FhirPeriodUnit.Day };
    const exact = wire({ ...oral, timing: { code: { coding: [{ system: GTS, code }] }, repeat } });
    const timing = { code: { coding: [{ system: GTS, code }] }, repeat: {
      ...repeat, ...(frequencyBound ? { frequencyMax: repeat.frequency } : {}),
      ...(periodBound ? { periodMax: repeat.period } : {})
    } };
    const source = wire({ ...oral, timing });
    const snapshot = fresh(source);
    for (const input of views(source)) {
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const)
        expect(normalized(input, locale, style)).toBe(normalized(exact, locale, style));
      expect(normalized(input)).toMatch(hours === 1 ? /every (?:1 )?hour/ : new RegExp("every " + hours + " hours"));
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing)
        .toEqual(timing);
    }
    expect(source).toEqual(snapshot);
  });

  it("states an equal daily frequency bound as an exact count without rewriting it", () => {
    const timing = { repeat: { frequency: 3, frequencyMax: 3, period: 1, periodMax: 1,
      periodUnit: FhirPeriodUnit.Day } };
    const source = wire({ ...oral, timing });
    for (const input of views(source)) {
      expect(normalized(input)).toBe("Use 1 tablet three times daily.");
      expect(normalized(input, "th")).toBe("ใช้ครั้งละ 1 เม็ด วันละ 3 ครั้ง.");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing)
        .toEqual(timing);
    }
  });

  it("keeps exact coded cadence as one phrase", () => {
    const source = wire({ ...oral, timing: { code: { coding: [{ system: GTS, code: "TID" }] },
      repeat: { frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Day } } });
    expect(normalized(source)).toBe("Use 1 tablet three times daily.");
    expect(normalized(source, "en", "short")).toBe("1 tab TID");
    expect(normalized(source, "th")).toBe("ใช้ครั้งละ 1 เม็ด วันละ 3 ครั้ง.");
  });

  it.each(["clock", "event", "disjoint"] as const)("does not disclose a displaced or incompatible coded cadence: %s", kind => {
    const source = wire({ ...oral, timing: { code: { coding: [{ system: GTS, code: "TID" }] }, repeat: {
      frequency: 1, frequencyMax: kind === "disjoint" ? 2 : 4, period: 1, periodUnit: FhirPeriodUnit.Day,
      ...(kind === "clock" ? { timeOfDay: ["08:00:00"] } : {}),
      ...(kind === "event" ? { when: [EventTiming["Before Breakfast"]] } : {})
    } } });
    for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const)
      expect(normalized(source, locale, style)).not.toContain("TID");
    expect(source.step[0].component[0].timing?.code?.coding?.[0].code).toBe("TID");
  });

  for (const activity of [false, true]) {
    it.each([
      [0.25, 0.75, "15–45 วินาที"],
      [0.25, 0.25, "15 วินาที"],
      [1, 2, "1–2 นาที"],
      [0.75, 1.5, "0.75–1.5 นาที"]
    ])("localizes offset %s–%s minutes with activity=" + activity, (low, high, expected) => {
      const extension = activity ? [{
        url: TIMING_ACTIVITY_WINDOW_EXTENSION_URL,
        extension: [
          { url: "relation", valueCode: "before" },
          { url: "activity", valueCodeableConcept: {
            text: "exercise", coding: [{ system: SNOMED, code: "256235009", display: "Exercise" }]
          } },
          { url: "offsetMin", valueQuantity: { value: low, unit: "minutes", system: "http://unitsofmeasure.org", code: "min" } },
          { url: "offsetMax", valueQuantity: { value: high, unit: "minutes", system: "http://unitsofmeasure.org", code: "min" } }
        ]
      }] : [
        { url: TIMING_OFFSET_MIN_EXTENSION_URL, valueDecimal: low },
        { url: TIMING_OFFSET_MAX_EXTENSION_URL, valueDecimal: high }
      ];
      const source = wire({ ...oral, timing: { repeat: {
        ...(activity ? {} : { when: [EventTiming["Before Breakfast"]] }), extension
      } } });
      for (const input of views(source)) {
        const anchor = activity ? "ออกกำลังกาย" : "อาหารเช้า";
        for (const style of ["short", "long"] as const) {
          const text = normalized(input, "th", style);
          expect(text).toContain("ก่อน" + anchor + " " + expected);
          expect(text).not.toContain("หลัง" + anchor);
        }
      }
      expect(source.step[0].component[0].timing?.repeat?.extension).toEqual(extension);
    });
  }

  it.each([1, 3])("states %s total phase performances in Thai", count => {
    const source = wire({ ...oral, timing: { repeat: {
      frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
      boundsDuration: { value: 1, unit: "d" }
    } } }, count);
    for (const input of views(source))
      expect(normalized(input, "th")).toContain("ทำขั้นตอนนี้ทั้งหมด " + count + " ครั้ง");
    expect(importCanonicalCourse(source).stages[0].count).toBe(count);
    expect(calculateTotalUnits({
      dosage: source, orderedAt: new Date("2026-01-01T00:00:00Z"), from: new Date("2026-01-01T00:00:00Z"),
      durationValue: 3, durationUnit: FhirPeriodUnit.Day, timeZone: "UTC"
    })).toMatchObject({ totalUnits: count, unit: "tab" });
  });

  it.each(["via intravitreal route", "intravitreal route"])("recognizes the registered route head in %s", route => {
    const source = wire({ route: { text: route }, doseAndRate: [{ doseQuantity: { value: 0.05, unit: "mL" } }] });
    for (const input of views(source)) expect(normalized(input)).toMatch(/^Inject 0\.05 mL/);
    expect(projectCanonicalCourse(importCanonicalCourse(source)).fhirNext.step[0].component[0].route?.text).toBe(route);
  });

  it("does not read the positional word in as an intranasal route", () => {
    const source = wire({ route: { text: "in the left eye" }, doseAndRate: [{ doseQuantity: { value: 0.05, unit: "mL" } }] });
    expect(normalized(source)).toContain("in the left eye");
    expect(normalized(source)).not.toMatch(/nasal|nostril/i);
  });
});

describe("specific instruction sites and PRN reasons", () => {
  it.each([
    ["eye", "ตา", "หลับตา 1 นาที"],
    ["eyes", "ตา", "หลับตา 1 นาที"],
    ["left eye", "ตาซ้าย", "หลับตา (ตาซ้าย) 1 นาที"],
    ["right eye", "ตาขวา", "หลับตา (ตาขวา) 1 นาที"]
  ])("keeps the supplied %s target when a close action identifies generic eye anatomy", (site, thai, expected) => {
    const sourceText = "Close " + site + " for 1 minute";
    const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "close", semanticClass: "manipulate" },
      args: [
        { role: AdviceArgumentRole.Site, conceptId: "eye", text: site, i18n: { th: thai } },
        { role: AdviceArgumentRole.Duration, text: "1 minute", quantity: { value: 1, unit: "min" } }
      ], span: { start: 0, end: sourceText.length }, sourceText
    }] };
    const source = wire({ extension: [buildInstructionGraphExtension(graph)!] });
    expect(realizeInstructionGraph(graph, "th")).toBe(expected);
    expect(realizeInstructionGraph(parseInstructionGraphExtension(source.step[0].component[0].extension)!, "th")).toBe(expected);
    for (const input of views(source)) expect(normalized(input, "th")).toContain(expected);
  });

  it.each([undefined, "ตาซ้ายตามคำแนะนำที่ให้ไว้"])(
    "retains graph-only Site wording beside a matching structured site (override %s)", structuredTranslation => {
    const graphTranslation = "ตาซ้ายตามแพทย์ระบุ";
    const coding = { system: SNOMED, code: "1290031003", display: "Left eye" };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      force: AdviceForce.Sequence, predicate: { lemma: "instill" }, span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Amount, text: "1 drop", quantity: { value: 1, unit: "drop" } },
        { role: AdviceArgumentRole.Site, text: "left eye", normalized: "left eye", coding,
          i18n: { th: graphTranslation } },
        { role: AdviceArgumentRole.Manner, text: "slowly", normalized: "slowly",
          i18n: { en: "slowly", th: "ช้าๆ" } }
      ]
    }] };
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      method: { text: "Instill" }, site: { concept: { text: "left eye", coding: [coding],
        ...(structuredTranslation ? { _text: buildTranslationPrimitiveElement({ th: structuredTranslation }) } : {})
      } }, extension: [buildInstructionGraphExtension(graph)!] });
    const saved = fresh(source);
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      expect(normalized(input, "th")).toContain(structuredTranslation ?? graphTranslation);
      const english = normalized(input).toLowerCase();
      expect(english).toContain("1 drop");
      expect(english).toContain("left eye");
      expect(english).toContain("slowly");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(source).toEqual(saved);
  });

  it.each([
    ["along the edge of", "along the edge of the left nostril"],
    ["under", "under the left nostril"]
  ])("retains the site for a supplied %s spatial relation", (relationText, expected) => {
    const extension = buildBodySiteSpatialRelationExtension({
      relationText, targetText: "left nostril", sourceText: expected
    })!;
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { concept: { extension: [extension] } } });
    for (const input of views(source)) {
      expect(normalized(input)).toContain(expected);
      expect(normalized(input, "en", "short")).toContain(expected);
      const current = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(current.site?.concept?.extension).toContainEqual(extension);
    }
  });

  it.each([undefined, "Pain", "left knee pain"])("keeps a coded finding site beside reason text %s", label => {
    const reason = { ...(label ? { text: label } : {}),
      coding: [{ system: SNOMED, code: "22253000:363698007=82169009" }] };
    const source = wire({ ...oral, asNeeded: true, asNeededFor: [reason] });
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "en", style);
        expect(text.toLowerCase()).toContain(label === "left knee pain" ? "left knee pain" : "pain at left knee");
        expect(text.split("left knee")).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor).toEqual([reason]);
    }
  });

  it.each([false, true])("keeps an unlabelled onset reason visibly PRN with another reason=%s", withHeadache => {
    const onset = { coding: [{ system: "urn:clinic:reason", code: "trigger" }],
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-prn-trigger-phase", valueCode: "onset" }] };
    const headache = { text: "headache", coding: [{ system: SNOMED, code: "25064002", display: "Headache" }] };
    const reasons = withHeadache ? [onset, headache] : [onset];
    const source = wire({ ...oral, asNeeded: true, asNeededFor: reasons });
    const before = JSON.stringify(source);
    for (const input of views(source)) {
      const inputBefore = JSON.stringify(input);
      const text = normalized(input);
      expect(text).toContain("as needed (onset reason needs review)");
      if (withHeadache) expect(text).toContain("or as needed for headache");
      for (const style of ["short", "long"] as const) {
        const thai = normalized(input, "th", style);
        expect(thai).toContain("ใช้เมื่อจำเป็น (โปรดทบทวนเหตุผลเมื่อเริ่มอาการ)");
        expect(thai).toContain("1 เม็ด");
        if (withHeadache) expect(thai).toContain("หรือใช้เมื่อปวดศีรษะ");
      }
      const current = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(current.asNeeded).toBe(true);
      expect(current.doseAndRate?.[0].doseQuantity?.value).toBe(1);
      expect(current.asNeededFor).toEqual(reasons);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(JSON.stringify(source)).toBe(before);
  });
});

describe("reviewf0fd complete clinical wording", () => {
  it.each(["none", "calendar", "condition-and-calendar"])("retains qualifications on rich amounts: %s", qualification => {
    const qualified = qualification !== "none", guarded = qualification === "condition-and-calendar";
    const component: FhirR6Dosage = {
      text: "Infuse over 2 hours",
      doseAndRate: [{ rateQuantity: { value: 5, unit: "mL/h", system: "http://unitsofmeasure.org", code: "mL/h" } }],
      additionalInstruction: [{ text: "Call the clinic" }],
      ...(guarded ? { condition: [{
        code: { coding: [{ system: "http://loinc.org", code: "8480-6" }], text: "sbp" },
        operation: "gt" as const, valueQuantity: { value: 160 }, text: "SBP > 160"
      }] } : {}),
      ...(qualified ? {
        modifierExtension: [{ url: DOSAGE_EXCLUDED_DATES_R5_URL, extension: [{ url: "date", valueDate: "2027-01-02" }] }],
        extension: [{ url: DOSAGE_EXCLUDED_WEEKDAYS_R5_URL, extension: [{ url: "day", valueCode: "mon" }] }]
      } : {})
    };
    const source = wire(component), before = JSON.stringify(source);
    for (const input of views(source)) for (const locale of ["en", "th"]) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, locale, style);
        const [current, authored] = text.split(locale === "en" ? "; original directions: " : "; ข้อความเดิม: ");
        expect(current).toContain("5 mL/h");
        if (qualified && !guarded) {
          // This existing public path composes one qualified authored primary.
          expect(text).toContain(component.text);
          expect(text).toContain("2027-01-02");
          expect(text).toContain(locale === "en" ? "Monday" : "จันทร์");
        } else {
          expect(authored, text).toContain(component.text);
          if (guarded) for (const part of [current, authored]) {
            expect(part).toContain("SBP > 160");
            expect(part).toContain("2027-01-02");
            expect(part).toContain(locale === "en" ? "Monday" : "จันทร์");
          }
          else expect(authored).toBe(component.text);
          if (style === "long") expect(authored).not.toContain("Call the clinic");
        }
        if (style === "long") expect(current).toContain("Call the clinic");
      }
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each([
    [RouteCode["Intramuscular route"], "left thigh", "61396006", "intramuscularly"],
    [RouteCode["Intramuscular route"], "left buttock", "723979003", "intramuscularly"],
    [RouteCode["Subcutaneous route"], "abdomen", "302553009", "subcutaneously"],
    [RouteCode["Intravenous route"], "left arm", "368208006", "intravenously"],
    [RouteCode["Intravitreal route (qualifier value)"], "left eye", "8966001", "intravitreally"]
  ])("retains injection route %s beside the selected %s site", (code, siteText, siteCode, routeText) => {
    const route = { coding: [{ system: SNOMED, code }] };
    const site = { concept: { text: siteText, coding: [{ system: SNOMED, code: siteCode }] } };
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }], route, site });
    const before = JSON.stringify(source);
    for (const input of views(source)) {
      const text = normalized(input);
      expect(text).toContain("Inject");
      expect(text).toContain(routeText);
      expect(text.split(siteText)).toHaveLength(2);
      expect(text.split(routeText)).toHaveLength(2);
      const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(projected.route).toEqual(route);
      expect(projected.site).toEqual(site);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each([
    [RouteCode["Intramuscular route"], "muscle", "362876008", "intramuscularly"],
    [RouteCode["Intravenous route"], "vein", "181367001", "intravenously"]
  ])("lets an explicit anatomical compartment convey route %s", (code, siteText, siteCode, routeText) => {
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }],
      route: { coding: [{ system: SNOMED, code }] },
      site: { concept: { text: siteText, coding: [{ system: SNOMED, code: siteCode }] } }
    });
    for (const input of views(source)) {
      const text = normalized(input);
      expect(text).toContain("into the " + siteText);
      expect(text).not.toContain(routeText);
    }
  });

  it("retains the injection route when a spatial relation does not enter its compartment", () => {
    const spatial = buildBodySiteSpatialRelationExtension({
      relationText: "near", targetText: "vein", targetCoding: { system: SNOMED, code: "181367001" }
    })!;
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Intravenous route"] }] },
      site: { concept: { extension: [spatial] } }
    });
    for (const input of views(source)) {
      const text = normalized(input);
      expect(text).toContain("intravenously");
      expect(text).toContain("near the vein");
    }
  });

  it.each([
    ["left knee", "82169009", "82169009", "below the left knee", "severe pain at left knee", "below", "severe pain at left knee"],
    ["left knee", "82169009", "82169009", "above the left knee", "severe pain at left knee", "above", "severe pain at left knee"],
    ["left knee", "82169009", "82169009", "to the left knee", "severe pain", undefined, "severe pain at left knee"],
    ["left heel", "723606006", "22335008", "to the left heel", "severe pain at left foot", undefined],
    ["foot", "56459004", "22335008", "to the foot", "severe pain at left foot", undefined],
    ["right foot", "7769000", "22335008", "to the right foot", "severe pain at left foot", undefined],
    ["left foot", "22335008", "723606006", "to the left foot", "severe pain at left heel", undefined],
    ["left arm", "368208006", "82169009", "to the left arm", "severe pain at left knee", undefined],
    ["clinician-marked area beside the ear", "181178004", "181178004", "clinician-marked area beside the ear", "severe pain at ear canal", undefined],
    ["clinician-marked area", "731077003", "731077003", "clinician-marked area", "severe pain at back of hand", undefined],
    ["back of hand", "731077003", "731077003", "to the back of the hand", "severe pain", undefined, "severe pain at back of hand"],
    ["ear canal", "181178004", "181178004", "in the ear canal", "severe pain", undefined, "severe pain at ear canal"]
  ] as const)("composes the rendered %s site with coded PRN anatomy %s (%s)", (siteText, siteCode, findingCode, sitePhrase, longReason, relationText, shortReason) => {
    const site = { concept: {
      text: siteText, coding: [{ system: SNOMED, code: siteCode }],
      ...(relationText ? { extension: [buildBodySiteSpatialRelationExtension({
        relationText, targetText: siteText, targetCoding: { system: SNOMED, code: siteCode }
      })!] } : {})
    } };
    const reason = { text: "severe pain", coding: [{ system: SNOMED, code: "22253000:363698007=" + findingCode }] };
    const source = wire({
      doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] },
      site, asNeeded: true, asNeededFor: [reason]
    }), before = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "en", style);
        const expectedReason = style === "short" ? shortReason ?? longReason : longReason;
        expect(text).toContain(expectedReason);
        expect(text.split(sitePhrase)).toHaveLength(2);
        if (style === "short") expect(text.split("PRN ")[1]).toBe(expectedReason);
        if (expectedReason === "severe pain") expect(text).not.toContain("severe pain at ");
        if (relationText) {
          const thai = normalized(input, "th", style);
          expect(thai).toContain("severe painที่เข่าซ้าย");
          expect(thai).toContain(relationText === "below" ? "ใต้เข่าซ้าย" : "เหนือเข่าซ้าย");
        }
      }
      const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(projected.site).toEqual(site);
      expect(projected.asNeededFor).toEqual([reason]);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it("retains independently authored PRN and administration relations to the same anatomy", () => {
    const coding = { system: SNOMED, code: "82169009" };
    const site = { concept: { text: "left knee", coding: [coding],
      extension: [buildBodySiteSpatialRelationExtension({
        relationText: "above", targetText: "left knee", targetCoding: coding
      })!] } };
    const reason = { text: "severe pain",
      coding: [{ system: SNOMED, code: "22253000:363698007=82169009" }],
      extension: [buildBodySiteSpatialRelationExtension({
        relationText: "below", targetText: "left knee", targetCoding: coding
      })!]
    };
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] },
      site, asNeeded: true, asNeededFor: [reason]
    }), before = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "en", style);
        expect(text).toContain("severe pain below the left knee");
        expect(text.split("above the left knee")).toHaveLength(2);
        expect(text.split("below the left knee")).toHaveLength(2);
      }
      const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(projected.site).toEqual(site);
      expect(projected.asNeededFor).toEqual([reason]);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each([
    ["severe pain", "72696002", "severe pain at knee"],
    ["severe knee pain", "72696002", "severe knee pain"],
    ["pain in the knee", "72696002", "pain in the knee"],
    ["severe pain", "82169009", "severe pain at left knee"],
    ["severe left knee pain", "82169009", "severe left knee pain"],
    ["severe left knee pain", "72696002", "severe left knee pain"],
    ["severe left gluteal pain", "723979003", "severe left gluteal pain"],
    ["severe left heel pain", "22335008", "severe left heel pain"],
    ["severe right heel pain", "7769000", "severe right heel pain"],
    ["severe left external auditory canal pain", "89644007", "severe left external auditory canal pain"],
    ["severe right external auditory canal pain", "25577004", "severe right external auditory canal pain"],
    ["severe heel pain", "22335008", "severe heel pain at left foot"],
    ["severe right heel pain", "22335008", "severe right heel pain at left foot"],
    ["severe left foot pain", "723606006", "severe left foot pain at left heel"],
    ["severe left knee pain", "22335008", "severe left knee pain at left foot"]
  ])("preserves selected PRN wording and coded anatomy for %s (%s)", (label, siteCode, expected) => {
    for (const inDisplay of [false, true]) {
      const reason = {
        ...(inDisplay ? {} : { text: label }),
        coding: [{ system: SNOMED, code: "22253000:363698007=" + siteCode, ...(inDisplay ? { display: label } : {}) }]
      };
      const source = wire({ ...oral, asNeeded: true, asNeededFor: [reason] }), before = JSON.stringify(source);
      for (const input of views(source)) {
        for (const style of ["short", "long"] as const) {
          const text = normalized(input, "en", style);
          expect(text).toContain(expected);
          expect(text.split(expected)).toHaveLength(2);
          expect(text.split(" at ")).toHaveLength(expected.includes(" at ") ? 2 : 1);
          if (label.includes("knee")) expect(text.split("knee")).toHaveLength(2);
          if (label.includes("gluteal")) expect(text).not.toContain("buttock");
        }
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor).toEqual([reason]);
      }
      expect(JSON.stringify(source)).toBe(before);
    }
  });
});

describe("retained authored clinical details", () => {
  it("preserves a complete food alternative from fresh graphless coded advice", () => {
    const instruction = { text: "Take with or after food",
      coding: [{ system: SNOMED, code: "311504000", display: "With or after food" }] };
    const source = wire({ ...oral, additionalInstruction: [instruction] }), before = JSON.stringify(source);
    for (const input of views(source)) {
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const english = formatSig(input, "long", { locale: "en", realizationMode }).toLowerCase();
        expect(english.split("with or after food")).toHaveLength(2);
        const thai = formatSig(input, "long", { locale: "th", realizationMode });
        expect(thai.split("พร้อมหรือหลังอาหาร")).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].additionalInstruction)
        .toEqual([instruction]);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each([
    { label: "code-only stock advice", text: undefined, translated: undefined, expected: "a thin layer", stock: true },
    { label: "qualified advice", text: "Spread thinly on affected patches only", translated: undefined,
      expected: "spread thinly on affected patches only", stock: false },
    { label: "qualified English translation", text: "Apply thinly", translated: "Spread thinly on affected patches only",
      expected: "spread thinly on affected patches only", stock: false }
  ])("preserves effective thin-layer advice before folding: $label", fixture => {
    const instruction = { ...(fixture.text ? { text: fixture.text } : {}),
      coding: [{ system: SNOMED, code: "420162004" }],
      ...(fixture.translated ? { _text: buildTranslationPrimitiveElement({ en: fixture.translated }) } : {})
    };
    const source = wire({
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      additionalInstruction: [instruction]
    }), before = JSON.stringify(source);
    for (const input of views(source)) {
      const text = normalized(input).toLowerCase();
      expect(text).toContain(fixture.expected);
      expect(text.split(fixture.expected)).toHaveLength(2);
      if (!fixture.stock) expect(text).not.toContain("a thin layer");
      const component = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(component.additionalInstruction).toEqual([instruction]);
      expect(component.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each([
    { text: undefined, translated: undefined, display: undefined, expected: "slowly" },
    { text: "Slowly", translated: undefined, display: "Slowly", expected: "slowly" },
    { text: "Swallow slowly with a full glass of water", translated: undefined, display: "Slowly",
      expected: "swallow slowly with a full glass of water" },
    { text: "Swallow slowly with a full glass of water", translated: "Swallow slowly with a full glass of warm water",
      display: "Slowly", expected: "swallow slowly with a full glass of warm water" },
    { text: undefined, translated: undefined, display: "Swallow slowly with a full glass of water",
      expected: "swallow slowly with a full glass of water" }
  ])("preserves effective English wording beside Slowly coding: $expected ($text, $display)", fixture => {
    const instruction = { ...(fixture.text ? { text: fixture.text } : {}),
      coding: [{ system: SNOMED, code: "419443000", ...(fixture.display ? { display: fixture.display } : {}) }],
      ...(fixture.translated ? { _text: buildTranslationPrimitiveElement({ en: fixture.translated }) } : {})
    };
    const source = wire({ ...oral, additionalInstruction: [instruction] }), before = JSON.stringify(source);
    for (const input of views(source)) {
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const text = formatSig(input, "long", { locale: "en", realizationMode }).toLowerCase();
        expect(text).toContain(fixture.expected);
        expect(text.split(fixture.expected)).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].additionalInstruction)
        .toEqual([instruction]);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each([
    [undefined, undefined, "ช้าๆ"],
    ["Slowly", undefined, "ช้าๆ"],
    ["Take slowly with a full glass of water", undefined, "Take slowly with a full glass of water"],
    ["Take slowly with a full glass of water", "รับประทานช้าๆ พร้อมน้ำหนึ่งแก้วเต็ม", "รับประทานช้าๆ พร้อมน้ำหนึ่งแก้วเต็ม"]
  ] as const)("keeps extra directions beside Slowly coding: %s (%s)", (text, translated, expected) => {
    const instruction = { ...(text ? { text } : {}),
      coding: [{ system: SNOMED, code: "419443000", display: "Slowly" }],
      ...(translated ? { _text: { extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
          { url: "lang", valueCode: "th" }, { url: "content", valueString: translated }
        ]
      }] } } : {})
    };
    const source = wire({ ...oral, additionalInstruction: [instruction] }), before = JSON.stringify(source);
    for (const input of views(source)) {
      for (const realizationMode of ["normalized", "roundtrip"] as const)
        expect(formatSig(input, "long", { locale: "th", realizationMode })).toContain(expected);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].additionalInstruction)
        .toEqual([instruction]);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each(["lower eyelid", "lower eyelids", "lower lid", "lower lids"])(
    "preserves registered anatomical number for bilateral %s", text => {
      const site = { concept: { text, coding: [{ system: SNOMED, code: "80243003:272741003=51440002" }] } };
      const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }], site });
      const before = JSON.stringify(source);
      for (const input of views(source)) {
        expect(normalized(input)).toContain("both lower eyelids");
        expect(normalized(input)).not.toContain("eyelidses");
        expect(normalized(input, "th")).toContain("เปลือกตาส่วนล่างทั้งสองข้าง");
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].site).toEqual(site);
      }
      expect(JSON.stringify(source)).toBe(before);
    }
  );

  it.each([
    ["washing the treated area", undefined, "washing the treated area", "washing the treated area"],
    ["washing", undefined, "washing", "การล้าง"],
    ["การล้างบริเวณที่รักษา", "washing the treated area", "washing the treated area", "การล้างบริเวณที่รักษา"],
    [undefined, undefined, "washing", "การล้าง"]
  ] as const)("keeps the selected activity anchor beside its registered code: %s", (text, translated, expected, thai) => {
    const activity = { ...(text ? { text } : {}),
      coding: [{ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code: "washing", display: "washing" }],
      ...(translated ? { _text: { extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
          { url: "lang", valueCode: "en" }, { url: "content", valueString: translated }
        ]
      }] } } : {})
    };
    const extension = { url: TIMING_ACTIVITY_WINDOW_EXTENSION_URL, extension: [
      { url: "relation", valueCode: "before" }, { url: "activity", valueCodeableConcept: activity },
      { url: "offset", valueQuantity: { value: 30, unit: "minutes", system: "http://unitsofmeasure.org", code: "min" } }
    ] };
    const source = wire({ ...oral, timing: { repeat: { extension: [extension] } } }), before = JSON.stringify(source);
    for (const input of views(source)) for (const style of ["short", "long"] as const) {
      expect(normalized(input, "en", style)).toContain("30 minutes before " + expected);
      expect(normalized(input, "th", style)).toContain(thai);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it("labels two complete phase performances independently of three doses in each phase", () => {
    const source = wire({ ...oral, timing: { repeat: {
      count: 3, frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["09:00:00"]
    } } }, 2), before = JSON.stringify(source);
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
    for (const input of views(source)) {
      expect(normalized(input, "th")).toContain("ทำขั้นตอนนี้ทั้งหมด 2 ครั้ง");
      const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext;
      expect(projected.step[0].count).toBe(2);
      expect(projected.step[0].component[0].timing?.repeat?.count).toBe(3);
      expect(nextDueDoses(input, { ...query, limit: 10 })).toHaveLength(6);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
    }
    expect(JSON.stringify(source)).toBe(before);
  });
});

describe("independent imported wording and schedule restrictions", () => {
  const translation = (lang: string, content: string) => ({
    url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: lang }, { url: "content", valueString: content }
    ]
  });
  it.each([
    { text: undefined, whole: undefined, display: "physical therapy", code: "therapy", expected: "กายภาพบำบัด" },
    { text: "physical therapy", whole: undefined, display: "physical therapy", code: "therapy", expected: "กายภาพบำบัด" },
    { text: "physical therapy of the left shoulder", whole: undefined, display: "physical therapy", code: "therapy", expected: "physical therapy of the left shoulder" },
    { text: "physical therapy of the left shoulder", whole: "กายภาพบำบัดที่ไหล่ซ้าย", display: "physical therapy", code: "therapy", expected: "กายภาพบำบัดที่ไหล่ซ้าย" },
    { text: "washing", whole: undefined, display: "washing", code: "washing", expected: "การล้างด้วยวิธีที่กำหนด" }
  ])("retains the selected activity translation for $text / $code", fixture => {
    const activity = { ...(fixture.text ? { text: fixture.text } : {}),
      ...(fixture.whole ? { _text: { extension: [translation("th", fixture.whole)] } } : {}),
      coding: [{ system: fixture.code === "washing" ? "urn:ezmedicationinput:CodeSystem:medication-instruction-concept" : "urn:clinic:activity",
        code: fixture.code, display: fixture.display, _display: { extension: [
          translation("th", fixture.code === "washing" ? "การล้างด้วยวิธีที่กำหนด" : "กายภาพบำบัด")
        ] } }]
    };
    const extension = { url: TIMING_ACTIVITY_WINDOW_EXTENSION_URL, extension: [
      { url: "relation", valueCode: "before" }, { url: "activity", valueCodeableConcept: activity },
      { url: "offset", valueQuantity: { value: 30, unit: "min", code: "min" } }
    ] };
    const source = wire({ ...oral, timing: { repeat: { extension: [extension] } } }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) expect(normalized(input, "th", style)).toContain(fixture.expected);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing?.repeat?.extension)
        .toContainEqual(extension);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each(["weekly", "daily", "window-only"] as const)("keeps the %s clock restriction separate from cadence", cadence => {
    const extension = { url: TIMING_CLOCK_WINDOW_EXTENSION_URL, extension: [
      { url: "start", valueTime: "07:00:00" }, { url: "end", valueTime: "09:00:00" },
      { url: "endInclusive", valueBoolean: false }
    ] };
    const repeat = { ...(cadence === "weekly" ? { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Week, dayOfWeek: ["mon" as const] }
      : cadence === "daily" ? { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } : {}),
      extension: [extension] };
    const source = wire({ ...oral, timing: { repeat } }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const th = normalized(input, "th", style), en = normalized(input, "en", style);
        expect(th).toContain("07:00"); expect(th).toContain("09:00");
        expect(en).toContain("07:00"); expect(en).toContain("09:00");
        if (cadence !== "daily") { expect(th).not.toContain("ทุกวัน"); expect(en).not.toContain("each day"); }
        if (cadence === "weekly") {
          expect(en).toMatch(/\bMon(?:day)?\b/i);
          expect(th).toContain("จันทร์");
        } else if (cadence === "window-only") {
          expect(en).not.toMatch(/\b(?:Mon(?:day)?|daily|weekly|per day|per week)\b/i);
          expect(th).not.toMatch(/จันทร์|วันละครั้ง|สัปดาห์ละครั้ง/);
        }
      }
      if (cadence === "daily") {
        expect(normalized(input, "th")).toContain("วันละครั้ง");
        expect(normalized(input, "en")).toContain("daily");
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing?.repeat).toEqual(repeat);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    { text: "sharp pain during walking", relation: "around", target: "left knee", expected: "sharp pain during walking around the left knee" },
    { text: "sharp pain during walking around the left knee", relation: "around", target: "left knee", expected: "sharp pain during walking around the left knee" },
    { text: "sharp pain around the left knee during walking", relation: "around", target: "left knee", expected: "sharp pain around the left knee during walking" },
    { text: "sharp pain above the left knee during walking", relation: "around", target: "right knee", expected: "sharp pain above the left knee during walking around the right knee" },
    { text: "sharp pain during walking", relation: undefined, target: undefined, expected: "sharp pain during walking" }
  ])("keeps an independent PRN spatial detail beside $text", fixture => {
    const spatial = fixture.relation ? buildBodySiteSpatialRelationExtension({
      relationText: fixture.relation, targetText: fixture.target
    })! : undefined;
    const reason = { text: fixture.text, ...(spatial ? { extension: [spatial] } : {}) };
    const source = wire({ ...oral, asNeeded: true, asNeededFor: [reason] }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "en", style);
        expect(text).toContain(fixture.expected);
        if (fixture.target) expect(text.split("around the " + fixture.target)).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor).toEqual([reason]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    { text: "Oral inhalation, via spacer", code: undefined, unit: "puff", action: "Use" },
    { text: "Oral inhalation,via spacer", code: undefined, unit: "puff", action: "Use" },
    { text: "Oral inhalation; via spacer", code: undefined, unit: "puff", action: "Use" },
    { text: "Oral inhalation: via spacer", code: undefined, unit: "puff", action: "Use" },
    { text: "Oral inhalation (via spacer)", code: undefined, unit: "puff", action: "Use" },
    { text: "Oral inhalation via spacer", code: undefined, unit: "puff", action: "Use" },
    { text: "oral", code: undefined, unit: "tab", action: "Take" },
    { text: undefined, code: RouteCode["Oral route"], unit: "tab", action: "Take" },
    { text: undefined, code: RouteCode["Respiratory tract route (qualifier value)"], unit: "puff", action: "Use" }
  ])("retains the route head for $text / $code", fixture => {
    const route = { ...(fixture.text ? { text: fixture.text } : {}),
      ...(fixture.code ? { coding: [{ system: SNOMED, code: fixture.code }] } : {}) };
    const doseAndRate = [{ doseQuantity: { value: 1, unit: fixture.unit } }];
    const source = wire({ doseAndRate, route }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      const text = normalized(input);
      expect(text).toContain(fixture.action + " 1");
      if (fixture.action === "Use") { expect(text).toContain("via inhalation"); expect(text).not.toContain("orally"); }
      if (fixture.text?.includes("spacer")) expect(text).toContain(fixture.text);
      const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(projected.route).toEqual(route); expect(projected.doseAndRate).toEqual(doseAndRate);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });
});


describe("review73ba equivalent coded bedtime cadence", () => {
  it.each([
    { period: 24, unit: FhirPeriodUnit.Hour, frequency: 1, equalBounds: false },
    { period: 1440, unit: FhirPeriodUnit.Minute, frequency: 1, equalBounds: false },
    { period: 86400, unit: FhirPeriodUnit.Second, frequency: 1, equalBounds: false },
    { period: 48, unit: FhirPeriodUnit.Hour, frequency: 2, equalBounds: false },
    { period: 24, unit: FhirPeriodUnit.Hour, frequency: 1, equalBounds: true },
    { period: 1, unit: FhirPeriodUnit.Day, frequency: 1, equalBounds: false }
  ])("keeps bedtime with equivalent authored repeat %s", row => {
    const timing = { code: { coding: [{ code: "QHS" }] }, repeat: { frequency: row.frequency, period: row.period, periodUnit: row.unit,
      ...(row.equalBounds ? { frequencyMax: row.frequency, periodMax: row.period } : {}) } };
    for (const input of views(wire({ ...oral, timing }))) {
      expect(normalized(input)).toMatch(/bedtime/i);
      expect(normalized(input, "th")).toContain("ก่อนนอน");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing).toEqual(timing);
    }
  });
  it.each([
    { frequency: 1, period: 12, periodUnit: FhirPeriodUnit.Hour },
    { frequency: 1, period: 24, periodUnit: FhirPeriodUnit.Hour, timeOfDay: ["08:00:00"] },
    { frequency: 1, period: 24, periodUnit: FhirPeriodUnit.Hour, when: [EventTiming.Morning] }
  ])("keeps incompatible numeric, clock or event ownership %s", repeat => {
    const timing = { code: { coding: [{ code: "QHS" }] }, repeat };
    for (const input of views(wire({ ...oral, timing }))) {
      expect(normalized(input)).not.toMatch(/bedtime/i);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing).toEqual(timing);
    }
  });
});


describe("composition F3 signed relative boundary display", () => {
  const approx = parseSig("~ 30 mg po qd").fhirNext.step![0].component[0].doseAndRate![0].doseQuantity!.extension;
  const q = (value: number, approximate = false) => ({ value, unit: "min", code: "min",
    ...(approximate ? { extension: approx } : {}) });
  const cases = [
    { fields: { offsetRange: { high: q(-30) } }, expected: "no later than 30 minutes before Surgical procedure" },
    { fields: { offsetRange: { low: q(-60) } }, expected: "no earlier than 60 minutes before Surgical procedure" },
    { fields: { offsetRange: { low: q(-60), high: q(-30) } }, expected: "30 minutes – 60 minutes before Surgical procedure" },
    { fields: { offsetRange: { low: q(-60, true), high: q(-30) } }, expected: "30 minutes – ~60 minutes before Surgical procedure" },
    { fields: { offsetDuration: q(-30, true) }, expected: "~30 minutes before Surgical procedure" },
    { fields: { offsetRange: { low: q(-30, true), high: q(15) } }, expected: "~30 minutes before Surgical procedure – 15 minutes after Surgical procedure" },
    { fields: { offsetRange: { low: q(30) } }, expected: ">=30 minutes after Surgical procedure" }
  ];
  for (const side of ["start", "end"] as const) it.each(cases)(`preserves ${side} timing direction: $expected`, ({ fields, expected }) => {
    const boundary = { contextCode: { coding: [{ system: SNOMED, code: "387713003", display: "Surgical procedure" }] }, ...fields };
    const source: FhirR6DosageInstruction = { step: [{ [side]: boundary, component: [oral] }] };
    const before = structuredClone(source);
    for (const input of views(source)) {
      expect(normalized(input)).toContain(expected);
      const th = normalized(input, "th");
      if (expected.includes("before")) expect(th).toContain("ก่อนSurgical procedure");
      expect(th).not.toMatch(/-\d/);
      const returned = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0][side]!;
      if (fields.offsetDuration) {
        // Duration is a full Quantity: the existing R6 writer restores the
        // approximate comparator from its strict-R5 EMA transport extension.
        expect(returned.contextCode).toEqual(boundary.contextCode);
        expect(returned.offsetDuration).toMatchObject({ value: -30, unit: "min", code: "min" });
        expect(returned.offsetDuration?.comparator).toBe("~");
      } else expect(returned).toEqual(boundary);
    }
    expect(source).toEqual(before);
  });
  it.each([true, false])("preserves course provider ownership with optional point wording=%s", supplied => {
    const source: FhirR6DosageInstruction = { step: [{ start: { contextCode: { text: "procedure" },
      offsetRange: { low: q(-60) } }, component: [oral] }] };
    const course = { ...resolveSigLocalization("en")!.course!,
      timeUnit: () => "clinic-minutes",
      relativeTimeLimit: supplied ? (point: string, comparator: string) => `BOUND[${comparator}|${point}]` : undefined
    };
    const text = formatSig(source, "long", { i18n: { inherit: "en", course } });
    expect(text).toContain(supplied ? "BOUND[>=|60 clinic-minutes before procedure]" : ">= (60 clinic-minutes before procedure)");
    expect(source.step![0].start!.offsetRange!.low!.value).toBe(-60);
  });

});


describe("Thai finding-site and spatial composition", () => {
  it.each([
    { label: undefined, finding: "82169009", expected: "ปวด", target: "เข่าซ้าย", site: undefined, siteCode: undefined },
    { label: "Pain", finding: "82169009", expected: "ปวด", target: "เข่าซ้าย", site: undefined, siteCode: undefined },
    { label: "severe pain", finding: "723606006", expected: "severe pain", target: "ส้นเท้าซ้าย", site: "left foot", siteCode: "22335008" },
    { label: "ปวดรุนแรง", finding: "723606006", expected: "ปวดรุนแรง", target: "ส้นเท้าซ้าย", site: "left foot", siteCode: "22335008" },
    { label: "ปวดเข่าซ้ายมาก", finding: "82169009", expected: "ปวดเข่าซ้ายมาก", target: "เข่าซ้าย", site: undefined, siteCode: undefined },
    { label: "ปวด", finding: "82169009", expected: "ปวด", target: "เข่าซ้าย", site: "left knee", siteCode: "82169009" },
    { label: "ปวด", finding: "22335008", expected: "ปวด", target: "ส้นเท้าซ้าย", site: "left heel", siteCode: "723606006" },
    { label: "ปวดเข่าขวา", finding: "82169009", expected: "ปวดเข่าขวา", target: "เข่าซ้าย", site: undefined, siteCode: undefined }
  ])("retains the $finding finding beside $label and administration site $site", fixture => {
    const reason = { ...(fixture.label ? { text: fixture.label } : {}),
      coding: [{ system: SNOMED, code: "22253000:363698007=" + fixture.finding, display: "Pain" }] };
    const site = fixture.site ? { concept: { text: fixture.site,
      coding: [{ system: SNOMED, code: fixture.siteCode }] } } : undefined;
    const source = wire({ ...oral, asNeeded: true, asNeededFor: [reason], ...(site ? { site } : {}) });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "th", style);
        expect(text).toContain(fixture.expected);
        const independentCompactSite = style === "short" && fixture.siteCode === fixture.finding;
        expect(text.split(fixture.target)).toHaveLength(independentCompactSite ? 3 : 2);
        if (fixture.site === "left foot") expect(text).toContain("เท้าซ้าย");
      }
      const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0];
      expect(projected.asNeededFor).toEqual([reason]);
      expect(projected.site).toEqual(site);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    ["ปวด", "ปวดด้านหลังหูซ้าย"],
    ["ปวดด้านหลังหูซ้าย", "ปวดด้านหลังหูซ้าย"],
    ["ปวดด้านหลังหูซ้ายมาก", "ปวดด้านหลังหูซ้ายมาก"],
    ["ปวดด้านหน้าหูขวา", "ปวดด้านหน้าหูขวาด้านหลังหูซ้าย"],
    ["sharp pain while walking", "sharp pain while walkingด้านหลังหูซ้าย"]
  ])("retains the complete PRN relation once beside %s", (label, expected) => {
    const reason = { text: label, coding: [{ system: SNOMED, code: "22253000", display: "Pain" }],
      extension: [buildBodySiteSpatialRelationExtension({ relationText: "behind", targetText: "left ear" })!] };
    const source = wire({ ...oral, asNeeded: true, asNeededFor: [reason] }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "th", style);
        expect(text).toContain(expected);
        expect(text.split("ด้านหลังหูซ้าย")).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].asNeededFor).toEqual([reason]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("keeps a complete supplied Thai PRN translation and an independent relation intact", () => {
    const label = "ปวดรุนแรงตามที่คลินิกกำหนด";
    const translation = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
      extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: label }] }] };
    const reason = { text: "severe pain as directed by the clinic", _text: translation,
      coding: [{ system: SNOMED, code: "22253000:363698007=82169009", display: "Pain" }],
      extension: [buildBodySiteSpatialRelationExtension({ relationText: "below", targetText: "left knee" })!] };
    const site = { concept: { text: "left knee", coding: [{ system: SNOMED, code: "82169009" }],
      extension: [buildBodySiteSpatialRelationExtension({ relationText: "above", targetText: "left knee" })!] } };
    const source = wire({ ...oral, asNeeded: true, asNeededFor: [reason], site }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "th", style);
        expect(text).toContain(label + "ใต้เข่าซ้าย");
        expect(text).toContain("เหนือเข่าซ้าย");
        expect(text.split("ใต้เข่าซ้าย")).toHaveLength(2);
      }
      const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0];
      expect(projected.asNeededFor).toEqual([reason]); expect(projected.site).toEqual(site);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    ["1 tab po q6h prn pain at left knee", "82169009", "left knee", "เข่าซ้าย"],
    ["apply cream prn pain behind left ear", "89644007", "left ear", "หูซ้าย"]
  ])("does not export a bare-symptom translation for %s", (source, finding, englishSite, thaiSite) => {
    const parsed = parseSig(source, { locale: "en" }), saved = JSON.stringify(parsed);
    for (const rows of [parsed.fhir, projectCanonicalCourse(importCanonicalCourse(fresh(parsed.fhirNext))).fhir]) {
      const reason = rows[0].asNeededFor![0];
      expect(reason.coding![0].code).toBe("22253000:363698007=" + finding);
      expect(getPrimitiveTranslation(reason._text, "th")).toBeUndefined();
      expect(getPrimitiveTranslation(reason.coding![0]._display, "th")).toBeUndefined();
    }
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "th", style);
        expect(text.includes(thaiSite) || text.includes(englishSite)).toBe(true);
      }
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains exact stock and complete registered PRN translations", () => {
    const stock = parseSig("1 tab po prn pain", { locale: "en" });
    expect(getPrimitiveTranslation(stock.fhir[0].asNeededFor![0]._text, "th")).toBe("ปวด");
    const complete = "ปวดเข่าซ้ายตามอาการที่ระบุ";
    const parsed = parseSig("1 tab po prn pain at left knee", { locale: "en",
      prnReasonMap: { "pain at left knee": { text: "pain at left knee",
        coding: { system: SNOMED, code: "22253000:363698007=82169009", display: "pain at left knee" },
        i18n: { th: complete } } }
    });
    expect(getPrimitiveTranslation(parsed.fhir[0].asNeededFor![0]._text, "th")).toBe(complete);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const text = normalized(input, "th");
      expect(text).toContain(complete); expect(text.split("เข่าซ้าย")).toHaveLength(2);
    }
  });
});

describe("broader selected sites with independent spatial relations", () => {
  it.each([
    ["rash", "behind", "left ear", "to the rash behind the left ear", "ผื่นด้านหลังหูซ้าย"],
    ["wound", "below", "left knee", "to the wound below the left knee", "แผลใต้เข่าซ้าย"],
    ["lesion", "back", "left hand", "to the lesion at the back of the left hand", "รอยโรคด้านหลังมือซ้าย"],
    ["affected area", "top", "head", "to the affected area at the top of the head", "บริเวณที่มีอาการด้านบนของศีรษะ"],
    ["left ear", "behind", "left ear", "behind the left ear", "ด้านหลังหูซ้าย"],
    ["behind left ear", "behind", "left ear", "behind the left ear", "ด้านหลังหูซ้าย"],
    ["clinician-marked area", "behind", "left ear", "to the clinician-marked area behind the left ear", "clinician-marked areaด้านหลังหูซ้าย"]
  ])("retains %s beside its %s %s relation", (siteText, relationText, targetText, en, th) => {
    const site = { concept: { text: siteText, extension: [
      buildBodySiteSpatialRelationExtension({ relationText, targetText })!
    ] } };
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "FTU" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }, site });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const english = normalized(input, "en", style), thai = normalized(input, "th", style);
        expect(english).toContain(en); expect(thai).toContain(th);
        expect(english.split(en)).toHaveLength(2); expect(thai.split(th)).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].site).toEqual(site);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });
});

describe("composition F7 coordinated warnings and clause replay", () => {
  it.each([
    "Take 1 tablet daily; do not crush and do not chew",
    "รับประทาน 1 เม็ด วันละครั้ง ห้ามเคี้ยวและห้ามบด",
    "Take 1 tablet daily; do not crush or chew"
  ])("retains coordinated prohibitions without an invented sequence: %s", source => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), en = normalized(input), th = normalized(input, "th");
      expect(en).toMatch(/do not crush/i); expect(en).toMatch(/do not chew/i);
      expect(en).not.toMatch(/then/i);
      expect(th).toContain("ห้ามบด"); expect(th).toContain("ห้ามเคี้ยว");
      expect(th).not.toContain("จากนั้น");
      expect(input).toEqual(before);
    }
  });
  it.each([
    { locale: "th", source: "รับประทาน 1 เม็ด เช้า และ 1 เม็ด เย็น; ห้ามเคี้ยวและห้ามบด", morning: "เช้า", evening: "เย็น" },
    { locale: "en", source: "1 tab PO morning and 1 tab PO evening; do not crush or chew", morning: "morning", evening: "evening" }
  ])("keeps each $locale row's replay inside its own administration", ({ locale, source, morning, evening }) => {
    const parsed = parseSig(source, { locale, realizationMode: "roundtrip" });
    for (const rows of [parsed.fhir, fresh(parsed.fhir)]) {
      const before = structuredClone(rows);
      expect(rows).toHaveLength(2);
      const first = formatSig(rows[0], "long", { locale, realizationMode: "roundtrip" });
      const second = formatSig(rows[1], "long", { locale, realizationMode: "roundtrip" });
      expect(first).toContain(morning); expect(first).not.toContain(evening);
      expect(second).toContain(evening); expect(second).not.toContain(morning);
      const joined = formatSigBatch(rows, "long", { locale, realizationMode: "roundtrip" });
      expect(joined.split(morning)).toHaveLength(2);
      expect(joined.split(evening)).toHaveLength(2);
      expect(rows).toEqual(before);
    }
  });
});


describe("composition F7 replay and sequence controls", () => {
  it.each([
    { source: "Take 1 tablet daily; do not crush, then do not chew",
      en: "Do not crush; then do not chew", th: "ห้ามบด จากนั้นห้ามเคี้ยว" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ห้ามเคี้ยว จากนั้นห้ามบด",
      en: "Do not chew; then do not crush", th: "ห้ามเคี้ยว จากนั้นห้ามบด" },
  ])("preserves an explicitly authored warning sequence: $source", ({ source, en, th }) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input)).toContain(en);
      expect(normalized(input, "th")).toContain(th);
    }
  });
  it("preserves authored single-clause Thai roundtrip", () => {
    const source = "รับประทาน 1 เม็ด เช้า; ห้ามเคี้ยวและห้ามบด";
    const options = { locale: "th", realizationMode: "roundtrip" as const };
    const parsed = parseSig(source, options);
    expect(parsed.fhir).toHaveLength(1);
    for (const rows of [parsed.fhir, fresh(parsed.fhir)]) {
      expect(formatSig(rows[0], "long", options)).toBe(source);
      expect(formatSigBatch(rows, "long", options)).toBe(source);
    }
  });
});


describe("composition F7 current-row source scope", () => {
  it.each([
    { kind: "unheaded dose", source: "1 เม็ด เช้า และ 1 เม็ด เย็น; ห้ามเคี้ยวและห้ามบด" },
    { kind: "typed primary span", source: "ล้างมือก่อนใช้ยา รับประทาน 1 เม็ด เช้า และ 1 เม็ด เย็น; ห้ามเคี้ยวและห้ามบด" },
  ])("does not replay another administration through $kind", ({ source }) => {
    const options = { locale: "th", realizationMode: "roundtrip" as const };
    const parsed = parseSig(source, options);
    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.sourceProjectionVerified).toBe(false);
    const throughR6 = projectCanonicalCourse(importCanonicalCourse(fresh(parsed.fhirNext))).fhir;
    for (const rows of [parsed.fhir, fresh(parsed.fhir), fresh(throughR6)]) {
      const before = structuredClone(rows);
      const first = formatSig(rows[0], "long", options);
      const second = formatSig(rows[1], "long", options);
      expect(first).toContain("เช้า"); expect(first).not.toContain("เย็น");
      expect(second).toContain("เย็น"); expect(second).not.toContain("เช้า");
      const joined = formatSigBatch(rows, "long", options);
      expect(joined.split("เช้า")).toHaveLength(2);
      expect(joined.split("เย็น")).toHaveLength(2);
      expect(rows).toEqual(before);
    }
  });
});


describe("composed PRN wording without coded anatomy", () => {
  it.each([
    { label: "complete Thai source", text: "คันบริเวณที่ทำเครื่องหมายไว้", translated: undefined,
      codingTranslation: undefined, system: "urn:clinic:reasons", code: "ITCH", display: "Clinic itch",
      expected: "คันบริเวณที่ทำเครื่องหมายไว้" },
    { label: "complete Thai source beside a translated focus", text: "คันบริเวณที่ทำเครื่องหมายไว้", translated: undefined,
      codingTranslation: "Clinic itch", system: "urn:clinic:reasons", code: "ITCH", display: "Clinic itch",
      expected: "คันบริเวณที่ทำเครื่องหมายไว้" },
    { label: "explicit complete English translation", text: "คันบริเวณที่ทำเครื่องหมายไว้", translated: "itching around the marked area",
      codingTranslation: undefined, system: "urn:clinic:reasons", code: "ITCH", display: "Clinic itch",
      expected: "itching around the marked area" },
    { label: "code-only clinic reason", text: undefined, translated: undefined,
      codingTranslation: undefined, system: "urn:clinic:reasons", code: "ITCH", display: "Clinic itch",
      expected: "Clinic itch" },
    { label: "matching complete stock reason", text: "ปวด", translated: undefined,
      codingTranslation: undefined, system: SNOMED, code: "22253000", display: "Pain", expected: "Pain" }
  ])("keeps the complete reason extent in an English preview: $label", fixture => {
    const reason = { ...(fixture.text ? { text: fixture.text } : {}),
      coding: [{ system: fixture.system, code: fixture.code, display: fixture.display,
        ...(fixture.codingTranslation ? { _display: buildTranslationPrimitiveElement({ en: fixture.codingTranslation }) } : {}) }],
      ...(fixture.translated ? { _text: buildTranslationPrimitiveElement({ en: fixture.translated }) } : {})
    };
    const source = wire({ ...oral, asNeeded: true, asNeededFor: [reason] }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "en", style).toLowerCase();
        expect(text).toContain(fixture.expected.toLowerCase());
        expect(text.split(fixture.expected.toLowerCase())).toHaveLength(2);
        if (fixture.text && fixture.expected !== fixture.display)
          expect(text).not.toContain(fixture.display.toLowerCase());
      }
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor;
      expect(retained).toEqual([reason]);
      expect(retained![0].coding![0].code).toBe(fixture.code);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    { label: "clinic namespace", system: "urn:clinic:reasons", code: "ITCH", phrase: "itch at treated crease" },
    { label: "clinic label on a stock code", system: SNOMED, code: "418363000", phrase: "itch at treated crease" },
    { label: "clinic focus beside recognized anatomy", system: "urn:clinic:reasons", code: "ITCH", phrase: "itch around the left knee" }
  ])("preserves caller focus metadata and the complete location for $label", async fixture => {
    const phrase = fixture.phrase;
    const selected = { text: "itch", i18n: { th: "อาการคันของคลินิก" },
      coding: { system: fixture.system, code: fixture.code, display: "Clinic itch",
        _display: { ...buildTranslationPrimitiveElement({ th: "คันของคลินิก" }), id: "clinic-focus-label" },
        i18n: { en: "Clinic itch", th: "คันของคลินิก" } }
    };
    const options: ParseOptions = { locale: "en", prnReasonMap: { itch: selected } };
    const savedSelection = JSON.stringify(selected);
    for (const parse of [parseSig, parseSigAsync]) for (const suffix of ["", " or nausea"]) {
      const parsed = await parse("1 tab po prn " + phrase + suffix, options);
      const prn = parsed.meta.canonical.clauses[0].prn!;
      const nativeReason = prn.reasons?.find(reason => reason.text === phrase) ?? prn.reason;
      expect(nativeReason?.text).toBe(phrase);
      expect(nativeReason?.coding).toMatchObject(selected.coding);
      expect(nativeReason?.i18n).toBeUndefined();
      const reason = parsed.fhir[0].asNeededFor!.find(reason => reason.text === phrase)!;
      expect(reason.text).toBe(phrase);
      expect(reason.coding![0]).toMatchObject({
        code: fixture.code, system: fixture.system, display: "Clinic itch", _display: { id: "clinic-focus-label" }
      });
      expect(reason.coding![0].code).not.toContain(":363698007=");
      expect(getPrimitiveTranslation(reason.coding![0]._display, "en")).toBe("Clinic itch");
      expect(getPrimitiveTranslation(reason.coding![0]._display, "th")).toBe("คันของคลินิก");
      expect(getPrimitiveTranslation(reason._text, "en")).toBeUndefined();
      expect(getPrimitiveTranslation(reason._text, "th")).toBeUndefined();
      const graphless = wire({ ...oral, asNeeded: true,
        asNeededFor: fresh(parsed.fhirNext.step[0].component[0].asNeededFor!) });
      const saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, ...views(graphless)]) {
        const before = JSON.stringify(input);
        for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
          const text = normalized(input, locale, style);
          expect(text).toContain(phrase);
          expect(text.split(phrase)).toHaveLength(2);
        }
        const retained = projectCanonicalCourse(importCanonicalCourse(input), {
          locale: "en"
        }).fhirNext.step[0].component[0].asNeededFor!.find(item => item.text === phrase);
        expect(retained).toEqual(reason);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
    expect(JSON.stringify(selected)).toBe(savedSelection);
  });

  it.each(["PRN map", "symptom map", "selection", "resolver"] as const)(
    "retains caller Coding provenance on the primary request path from %s", async provider => {
      const phrase = "itch at treated crease", source = "1 tab po prn " + phrase;
      const selected = { text: "itch", coding: { system: SNOMED, code: "418363000", display: "Clinic itch",
        _display: { ...buildTranslationPrimitiveElement({ th: "คันของคลินิก" }), id: "clinic-focus-label" },
        i18n: { en: "Clinic itch", th: "คันของคลินิก" } } };
      const options: ParseOptions = provider === "PRN map" ? { prnReasonMap: { itch: selected } }
        : provider === "symptom map" ? { symptomMap: { itch: selected } }
        : provider === "selection" ? { prnReasonSelections: { text: phrase, resolution: selected } }
        : { prnReasonResolvers: () => selected };
      const saved = JSON.stringify(selected);
      for (const apply of [applyPrnReasonCoding, applyPrnReasonCodingAsync]) {
        const state = parseClauseState(source);
        expect(state.prnReasonLookupRequest?.text).toBe(phrase);
        // Exercise the retained single-request entry with the same grammar-owned
        // request; the public single/coordinated inputs above cover request lists.
        state.prnReasonLookupRequests = [];
        state.asNeededReasons = undefined;
        await apply(state, options);
        expect(state.primaryClause.prn?.reason).toMatchObject({ text: phrase, coding: selected.coding });
        expect(state.primaryClause.prn?.reason?.i18n).toBeUndefined();
      }
      expect(JSON.stringify(selected)).toBe(saved);
    }
  );

  it.each([
    ["รับประทาน 1 เม็ด ทุก 6 ชั่วโมง เมื่อปวดที่เข่าซ้าย", "ปวดที่เข่าซ้าย", "22253000", "82169009"],
    ["รับประทาน 1 เม็ด เมื่อปวดรอบเข่าซ้าย", "ปวดรอบเข่าซ้าย", "22253000", ""],
    ["1 tab po prn pain at clinician-marked area", "pain at clinician-marked area", "22253000", ""],
    ["1 tab po prn itch at treated crease", "itch at treated crease", "418363000", ""]
  ])("keeps the already composed reason %s complete with only registered anatomy coding", (source, reasonText, focusCode, siteCode) => {
    const parsed = parseSig(source, { locale: "en" }), saved = JSON.stringify(parsed);
    const reason = parsed.fhir[0].asNeededFor![0];
    expect(reason.text).toBe(reasonText);
    // Thai left knee is now independently registered; opaque site controls
    // retain only their known symptom focus.
    expect(reason.coding![0].code).toBe(siteCode ? focusCode + ":363698007=" + siteCode : focusCode);
    expect(reason.coding![0].display).toBe(siteCode ? reasonText : undefined);
    expect(getPrimitiveTranslation(reason._text, "th")).toBeUndefined();
    expect(getPrimitiveTranslation(reason.coding![0]._display, "th")).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
        const text = normalized(input, locale, style);
        const expected = siteCode && locale === "en" ? "pain at left knee" : reasonText;
        expect(text).toContain(expected);
        expect(text.split(expected)).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["1 tab po prn pain", "22253000", "Pain", "ปวด"],
    ["ทาเมื่อปวดหลัง", "161891005", "Backache", "ปวดหลัง"]
  ])("retains the unqualified registered symptom metadata for %s", (source, code, display, thai) => {
    const parsed = parseSig(source, { locale: "en" });
    const reason = parsed.fhir[0].asNeededFor![0];
    expect(reason.coding![0]).toMatchObject({ code, display });
    expect(getPrimitiveTranslation(reason._text, "th")).toBe(thai);
    expect(getPrimitiveTranslation(reason.coding![0]._display, "th")).toBe(thai);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(normalized(input, "th")).toContain(thai);
  });

  it.each(["PRN map", "resolver", "async resolver"] as const)(
    "preserves an exact complete provider selection for an opaque located reason from %s", async provider => {
    const phrase = "pain at marked area", translated = "ปวดตรงจุดที่ทำเครื่องหมายตามที่กำหนด";
    const selected = { text: phrase,
      coding: { system: SNOMED, code: "22253000", display: "Selected located pain" }, i18n: { th: translated } };
    const options: ParseOptions = { locale: "en", ...(provider === "PRN map" ? { prnReasonMap: { [phrase]: selected } }
      : provider === "resolver" ? { prnReasonResolvers: () => selected }
      : { prnReasonResolvers: async () => selected }) };
    const before = JSON.stringify(selected);
    const parsed = provider === "async resolver" ? await parseSigAsync("1 tab po prn " + phrase, options)
      : parseSig("1 tab po prn " + phrase, options);
    expect(JSON.stringify(selected)).toBe(before);
    const reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason.text).toBe(phrase);
    expect(reason.coding![0]).toMatchObject({ code: "22253000", display: "Selected located pain" });
    expect(getPrimitiveTranslation(reason._text, "th")).toBe(translated);
    expect(getPrimitiveTranslation(reason.coding![0]._display, "th")).toBe(translated);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input, "th")).toContain(translated);
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("typed located PRN translation extent", () => {
  it.each([
    { label: "no Coding translation", display: "Itching", translated: undefined, complete: false },
    { label: "focus-only Coding translation", display: "Itching", translated: "Itching", complete: false },
    { label: "covering Coding translation", display: "คันที่หนังศีรษะ",
      translated: "Clinic itching at the scalp", complete: true }
  ])("composes English scalp wording with $label", fixture => {
    const reason = { text: "คันที่หนังศีรษะ", coding: [{
      system: SNOMED, code: "418363000:363698007=41695006", display: fixture.display,
      ...(fixture.translated ? { _display: buildTranslationPrimitiveElement({ en: fixture.translated }) } : {})
    }] };
    const source = wire({ ...oral, asNeeded: true, asNeededFor: [reason] }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "en", style).toLowerCase();
        expect(text).toMatch(/itch/);
        expect(text.split("scalp")).toHaveLength(2);
        expect(text).not.toContain("คันที่หนังศีรษะ");
        if (fixture.complete) expect(text).toContain("clinic itching at the scalp");
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor)
        .toEqual([reason]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });
});

describe("registered symptom predicates before located-reason composition", () => {
  it.each([
    ["รับประทาน 1 เม็ด เมื่อมีอาการปวด", "มีอาการปวด", "ปวด", "22253000", "Pain", "ปวด", "มีอาการปวด"],
    ["รับประทาน 1 เม็ด เมื่อมีอาการเวียนหัว", "มีอาการเวียนหัว", "เวียนหัว", "404640003", "Dizziness", "เวียนศีรษะ", "มีอาการเวียนหัว"],
    ["1 tab po when the patient has pain", "the patient has pain", "pain", "22253000", "Pain", "ปวด", "ปวด"]
  ])("retains complete stock predicate metadata for %s without inventing a site", (source, text, canonical, code, display, thai, renderedThai) => {
    const state = parseClauseState(source, { locale: "en" });
    expect(state.prnReasonLookupRequest).toMatchObject({ text, sourceText: text, canonical });
    expect(state.prnReasonLookupRequest?.locativeSiteCanonical).toBeUndefined();
    expect(state.prnReasonLookupRequest?.locativeSiteCoding).toBeUndefined();
    const parsed = parseSig(source, { locale: "en" }), saved = JSON.stringify(parsed);
    const reason = parsed.fhir[0].asNeededFor![0];
    expect(reason.text).toBe(text);
    expect(reason.coding![0]).toMatchObject({ system: SNOMED, code, display });
    expect(getPrimitiveTranslation(reason._text, "th")).toBe(thai);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input, "th")).toContain(renderedThai);
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps an exact complete provider definition ahead of stock predicate normalization", () => {
    const text = "มีอาการปวด", en = "Selected complete symptom statement";
    const parsed = parseSig("รับประทาน 1 เม็ด เมื่อ" + text, { locale: "en", prnReasonMap: {
      [text]: { text, coding: { system: "urn:clinic", code: "selected-state", display: "Selected symptom statement" }, i18n: { en, th: text } }
    } });
    const reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason.text).toBe(text);
    expect(reason.coding![0]).toMatchObject({ system: "urn:clinic", code: "selected-state", display: "Selected symptom statement" });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input, "en")).toContain(en);
      expect(normalized(input, "th")).toContain(text);
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("consumes the selected provider's existing state-lead capability", () => {
    const base = getAdviceLocaleAdapter("en"), locale = "qv-stock-prn-state";
    registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: {
      ...base.medicationConditions!, stateLeads: [/^observed\s+/iu]
    } });
    const source = "1 tab po when observed pain";
    const state = parseClauseState(source, { locale });
    expect(state.prnReasonLookupRequest).toMatchObject({
      text: "observed pain", sourceText: "observed pain", canonical: "pain"
    });
    expect(state.prnReasonLookupRequest?.locativeSiteCanonical).toBeUndefined();
    const parsed = parseSig(source, { locale });
    expect(parsed.fhir[0].asNeededFor![0]).toMatchObject({
      text: "observed pain", coding: [{ code: "22253000", display: "Pain" }]
    });
  });

  it.each([
    ["มีอาการปวดที่หูซ้าย", "left ear", "89644007", "pain at left ear"],
    ["มีอาการปวดที่เข่าซ้าย", "เข่าซ้าย", "82169009", "pain at left knee"]
  ])("retains the independently located reason %s after the same state lead", (text, site, siteCode, english) => {
    const source = "รับประทาน 1 เม็ด เมื่อ" + text;
    const state = parseClauseState(source, { locale: "en" });
    expect(state.prnReasonLookupRequest).toMatchObject({ text, sourceText: text, headCanonical: "ปวด", locativeSiteCanonical: site });
    expect(state.prnReasonLookupRequest?.locativeSiteCoding?.code).toBe(siteCode);
    const parsed = parseSig(source, { locale: "en" }), saved = JSON.stringify(parsed);
    const reason = parsed.fhir[0].asNeededFor![0];
    expect(reason.text).toBe(text);
    expect(reason.coding![0]).toMatchObject({
      system: SNOMED, code: siteCode ? "22253000:363698007=" + siteCode : "22253000"
    });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input, "en")).toContain(english);
      if (siteCode) expect(normalized(input, "en")).not.toContain(text);
      expect(normalized(input, "th")).toContain(text);
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("registered state leads on located symptom heads", () => {
  it.each([
    { text: "the patient has pain at left ear", site: "left ear", code: "22253000:363698007=89644007", thai: "ปวดที่หูซ้าย" },
    { text: "the patient has pain behind left ear", site: "behind left ear", code: "22253000:363698007=89644007", thai: "ปวดด้านหลังหูซ้าย", spatial: true },
    { text: "the patient has pain at clinician-marked area", site: "clinician marked area", code: "22253000", thai: "the patient has pain at clinician-marked area" }
  ])("preserves the known focus and actual site in $text", ({ text, site, code, thai, spatial }) => {
    const source = "1 tab po when " + text, options = { locale: "en" };
    const state = parseClauseState(source, options), request = state.prnReasonLookupRequest!;
    expect(request).toMatchObject({ text, sourceText: text, headCanonical: "pain", locativeSiteCanonical: site });
    expect(source.slice(request.range!.start, request.range!.end)).toBe(text);
    if (spatial) expect(request.locativeSiteSpatialRelation).toMatchObject({
      relationText: "behind", targetCoding: { code: "89644007" }, sourceText: "behind left ear"
    });
    const parsed = parseSig(source, options), saved = JSON.stringify(parsed), reason = parsed.fhir[0].asNeededFor![0];
    expect(reason).toMatchObject({ text, coding: [{ system: SNOMED, code }] });
    if (spatial) expect(parseBodySiteSpatialRelationExtension(reason)).toMatchObject({
      relationText: "behind", targetCoding: { code: "89644007" }, sourceText: "behind left ear"
    });
    else expect(parseBodySiteSpatialRelationExtension(reason)).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const style of ["short", "long"] as const) {
        const en = normalized(input, "en", style), th = normalized(input, "th", style);
        expect(en).toContain(text); expect(en.split(text)).toHaveLength(2);
        expect(th).toContain(thai); expect(th.split(thai)).toHaveLength(2);
        if (spatial) {
          expect(en.split("left ear")).toHaveLength(2);
          expect(th.split("หูซ้าย")).toHaveLength(2);
          expect(th).not.toContain("left ear");
        }
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps the known Thai focus when the existing spatial-looking tail is opaque", () => {
    const text = "มีอาการปวดด้านหลังหูซ้าย", source = "รับประทาน 1 เม็ด เมื่อ" + text;
    const state = parseClauseState(source, { locale: "en" });
    expect(state.prnReasonLookupRequest).toMatchObject({ text, sourceText: text, headCanonical: "ปวด" });
    expect(state.prnReasonLookupRequest?.locativeSiteCoding).toBeUndefined();
    expect(state.prnReasonLookupRequest?.locativeSiteSpatialRelation).toBeUndefined();
    const parsed = parseSig(source, { locale: "en" }), reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ system: SNOMED, code: "22253000" }] });
    expect(reason.coding![0].display).toBeUndefined();
    expect(parseBodySiteSpatialRelationExtension(reason)).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const locale of ["en", "th"]) expect(normalized(input, locale)).toContain(text);
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.opaqueSpans ?? []).toEqual([]);
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["at", "behind"])("retains an exact selected head definition before normalization beside %s", relation => {
    const head = "the patient has pain", text = head + " " + relation + " left ear";
    const options = { locale: "en", prnReasonMap: {
      [head]: { text: head, coding: { system: "urn:clinic:symptoms", code: "selected-pain", display: "Selected pain state" }, i18n: { th: "อาการปวดที่เลือก" } }
    } };
    const state = parseClauseState("1 tab po when " + text, options);
    expect(state.prnReasonLookupRequest?.headCanonical).toBe(head);
    const parsed = parseSig("1 tab po when " + text, options), reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ system: "urn:clinic:symptoms", code: "selected-pain" }] });
    expect(getPrimitiveTranslation(reason._text, "th")).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const locale of ["en", "th"]) {
        const output = normalized(input, locale);
        expect(output).toContain(text); expect(output.split("left ear")).toHaveLength(2);
        expect(output).not.toContain("หูซ้าย");
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains an exact complete provider definition over a registered state and head", () => {
    const text = "the patient has pain behind left ear", thai = "อาการเฉพาะที่คลินิกเลือกบริเวณด้านหลังหูซ้าย";
    const options = { locale: "en", prnReasonMap: {
      [text]: { text, coding: { system: "urn:clinic:symptoms", code: "selected-complete", display: "Selected complete finding" }, i18n: { th: thai } },
      "the patient has pain": { coding: { system: "urn:clinic:symptoms", code: "selected-head" } }
    } };
    const parsed = parseSig("1 tab po when " + text, options), reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ system: "urn:clinic:symptoms", code: "selected-complete" }] });
    expect(getPrimitiveTranslation(reason._text, "th")).toBe(thai);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input, "th")).toContain(thai);
      expect(normalized(input, "th").split("หูซ้าย")).toHaveLength(2);
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["at", "behind"])("retains an unknown qualified head beside %s without inventing its symptom coding", relation => {
    const text = "the patient has unfamiliar pain " + relation + " left ear";
    const parsed = parseSig("1 tab po when " + text, { locale: "en" }), saved = JSON.stringify(parsed);
    const reason = parsed.fhir[0].asNeededFor![0];
    expect(reason.text).toBe(text); expect(reason.coding).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const locale of ["en", "th"]) {
        const output = normalized(input, locale);
        expect(output).toContain(text); expect(output.split("left ear")).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
  it("uses a selected provider state lead for a known head without inventing a complete translation", () => {
    const base = getAdviceLocaleAdapter("en"), locale = "qv-located-state";
    registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: {
      ...base.medicationConditions!, stateLeads: [/^observed\s+/iu]
    } });
    const text = "observed pain behind left ear", source = "1 tab po when " + text;
    const state = parseClauseState(source, { locale });
    expect(state.prnReasonLookupRequest).toMatchObject({
      text, sourceText: text, headCanonical: "pain", locativeSiteCanonical: "behind left ear",
      locativeSiteCoding: { code: "89644007" },
      locativeSiteSpatialRelation: { relationText: "behind", sourceText: "behind left ear" }
    });
    const parsed = parseSig(source, { locale }), reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ system: SNOMED, code: "22253000:363698007=89644007" }] });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const outputLocale of ["en", "th"]) {
        const output = normalized(input, outputLocale);
        expect(output).toContain(text); expect(output.split("left ear")).toHaveLength(2);
        expect(output).not.toContain("หูซ้าย");
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

});

describe("complete registered located PRN wording", () => {
  it("preserves a recognized finer location rather than replacing it with its coded parent", () => {
    const foot = resolveBodySitePhrase("left foot")!.coding!;
    const text = "pain at left heel";
    const source = wire({ ...oral, asNeededFor: [{ text, coding: [{
      system: SNOMED, code: "22253000:363698007=" + foot.code
    }] }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      expect(normalized(input, "th")).toContain("ปวดที่ส้นเท้าซ้าย");
      expect(normalized(input, "th").split("ส้นเท้าซ้าย")).toHaveLength(2);
      expect(normalized(input, "en")).toContain(text);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("keeps an independently supplied finer spatial target beside known broader source wording", () => {
    const foot = resolveBodySitePhrase("left foot")!.coding!;
    const text = "ปวดด้านหลังเท้าซ้าย";
    const source = wire({ ...oral, asNeededFor: [{
      text, coding: [{ system: SNOMED, code: "22253000:363698007=" + foot.code }],
      extension: [buildBodySiteSpatialRelationExtension({
        relationText: "behind", targetText: "left heel", targetCoding: foot
      })!]
    }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const en = normalized(input, "en"), th = normalized(input, "th");
      expect(en).toContain("pain behind the left foot");
      expect(en).toContain("behind the left heel");
      expect(en.split("left heel")).toHaveLength(2);
      expect(th).toContain(text); expect(th).toContain("ด้านหลังส้นเท้าซ้าย");
      expect(parseBodySiteSpatialRelationExtension(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]))
        .toMatchObject({ relationText: "behind", targetText: "left heel", targetCoding: { code: foot.code } });
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("uses another registered symptom and retains an independently supplied relation", () => {
    const text = "itching at left knee";
    const source = wire({ ...oral, asNeededFor: [{
      text, coding: [{ system: SNOMED, code: "418363000:363698007=82169009" }],
      extension: [buildBodySiteSpatialRelationExtension({
        relationText: "behind", targetText: "left knee",
        targetCoding: { system: SNOMED, code: "82169009" }
      })!]
    }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const th = normalized(input, "th"), en = normalized(input, "en");
      expect(th).toContain("คันที่เข่าซ้าย"); expect(th).toContain("ด้านหลังเข่าซ้าย");
      expect(th.split("ด้านหลังเข่าซ้าย")).toHaveLength(2);
      expect(en).toContain(text); expect(en).toContain("behind the left knee");
      expect(parseBodySiteSpatialRelationExtension(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]))
        .toMatchObject({ relationText: "behind", targetCoding: { code: "82169009" } });
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    ["pain at left knee", "ปวดที่เข่าซ้าย", "82169009"],
    ["pain in right knee", "ปวดที่เข่าขวา", "6757004"],
    ["pain at both knees", "ปวดที่เข่าทั้งสองข้าง", "36701003"],
    ["the patient has pain at left ear", "ปวดที่หูซ้าย", "89644007"],
    ["behind left ear pain", "ปวดด้านหลังหูซ้าย", "89644007"]
  ])("translates the completely known source %s without changing its facts", (text, thai, siteCode) => {
    const parsed = parseSig("1 tab po when " + text, { locale: "en" });
    const reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ code: "22253000:363698007=" + siteCode }] });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const style of ["short", "long"] as const) {
        const output = normalized(input, "th", style);
        expect(output).toContain(thai);
        expect(output.split(thai)).toHaveLength(2);
        expect(output).not.toContain(text);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["pain at left knee", "ปวดที่เข่าซ้าย", "pain at left knee", "82169009"],
    ["ปวดที่เข่าซ้าย", "ปวดที่เข่าซ้าย", "pain at left knee", "82169009"],
    ["มีอาการปวดที่หูซ้าย", "มีอาการปวดที่หูซ้าย", "pain at left ear", "89644007"],
    ["pain at left knee only", "ปวดที่เข่าซ้ายเท่านั้น", "pain at left knee only", "82169009"]
  ])("realizes fresh typed locative reason %s in both languages", (text, thai, english, siteCode) => {
    const source = wire({ ...oral, asNeededFor: [{ text, coding: [{ system: SNOMED, code: "22253000:363698007=" + siteCode }] }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        expect(normalized(input, "th", style)).toContain(thai);
        const en = normalized(input, "en", style);
        expect(en).toContain(english); expect(en.split(english)).toHaveLength(2);
        if (text !== english) expect(en).not.toContain(text);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0].text).toBe(text);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0].coding![0].code).toBe("22253000:363698007=" + siteCode);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    ["Pain behind Left Ear", undefined, "ปวดด้านหลังหูซ้าย"],
    ["Pain behind Left Ear", "behind left ear", "ปวดด้านหลังหูซ้าย"],
    ["behind left ear pain", undefined, "ปวดด้านหลังหูซ้าย"],
    ["ปวดด้านหลังหูซ้าย", undefined, "ปวดด้านหลังหูซ้าย"],
    ["unfamiliar pain behind left ear", undefined, "unfamiliar pain behind left ear"]
  ])("recognizes complete spatial wording %s independently of optional sourceText %s", (text, sourceText, thai) => {
    const relation = { relationText: "behind", targetText: "left ear", targetCoding: { system: SNOMED, code: "89644007" }, ...(sourceText ? { sourceText } : {}) };
    const source = wire({ ...oral, asNeededFor: [{
      text, ...(text.startsWith("unfamiliar") ? {} : { coding: [{ system: SNOMED, code: "22253000:363698007=89644007" }] }),
      extension: [buildBodySiteSpatialRelationExtension(relation)!]
    }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const th = normalized(input, "th", style);
        expect(th).toContain(thai); expect(th.split(thai)).toHaveLength(2);
        if (text.startsWith("unfamiliar")) expect(th).not.toContain("หูซ้าย");
        else expect(th.split("หูซ้าย")).toHaveLength(2);
        const en = normalized(input, "en", style);
        if (text === "ปวดด้านหลังหูซ้าย") {
          expect(en).toContain("pain behind the left ear");
          expect(en).not.toContain(text);
        }
      }
      expect(parseBodySiteSpatialRelationExtension(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0])).toMatchObject(relation);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    ["severe pain at left knee", "22253000:363698007=82169009"],
    ["pain at clinician-marked area", "22253000"],
    ["itch at left knee", "22253000:363698007=82169009"],
    ["pain at right knee", "22253000:363698007=82169009"]
  ])("retains unmatched or conflicting authored wording %s", (text, code) => {
    const source = wire({ ...oral, asNeededFor: [{ text, coding: [{ system: SNOMED, code }] }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      expect(normalized(input, "th")).toContain(text);
      expect(normalized(input, "en")).toContain(text);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });
});


describe("equivalent authored anatomy beside a spatial target", () => {
  const siteViews = (text: string, code: string, targetText = "left ear", targetCode = "89644007") => {
    const site = { text, coding: [{ system: SNOMED, code }], extension: [
      buildBodySiteSpatialRelationExtension({ relationText: "behind", targetText,
        targetCoding: { system: SNOMED, code: targetCode } })!
    ] };
    const shared = { doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    return { site, inputs: [{ ...shared, site }, ...views(wire({ ...shared, site: { concept: site } }))] };
  };
  it.each([
    ["หูซ้าย", "left ear"],
    ["the left ear", "left ear"],
    ["left ear", "หูซ้าย"],
  ])("renders %s and spatial target %s once", (text, target) => {
    const { site, inputs } = siteViews(text, "89644007", target);
    for (const input of inputs) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const english = normalized(input, "en", style), thai = normalized(input, "th", style);
        expect(english).toContain("behind the left ear");
        expect(english.split("left ear")).toHaveLength(2);
        expect(thai).toContain("ด้านหลังหูซ้าย");
        expect(thai.split("หูซ้าย")).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].site).toEqual({ concept: site });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    ["rash", "89644007", "left ear", "89644007", "to the rash behind the left ear", "ผื่นด้านหลังหูซ้าย"],
    ["left ear only", "89644007", "left ear", "89644007", "only", "เท่านั้น"],
    ["left foot", "22335008", "left heel", "723606006", "to the left foot behind the left heel", "เท้าซ้ายด้านหลังส้นเท้าซ้าย"],
    ["right ear", "25577004", "left ear", "89644007", "the right ear behind the left ear", "หูขวาด้านหลังหูซ้าย"],
  ])("preserves distinct or qualified %s wording", (text, code, target, targetCode, en, th) => {
    const { site, inputs } = siteViews(text, code, target, targetCode);
    for (const input of inputs) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        expect(normalized(input, "en", style)).toContain(en);
        expect(normalized(input, "th", style)).toContain(th);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].site).toEqual({ concept: site });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("spatial site wording symmetry and coding displays", () => {
  const siteViews = (text: string | undefined, display: string | undefined,
    code: string, targetText: string, relationText = "behind") => {
    const site = { ...(text === undefined ? {} : { text }), coding: [{ system: SNOMED, code, ...(display === undefined ? {} : { display }) }], extension: [
      buildBodySiteSpatialRelationExtension({ relationText, targetText,
        targetCoding: { system: SNOMED, code } })!
    ] };
    const shared = { doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    return { site, inputs: [{ ...shared, site }, ...views(wire({ ...shared, site: { concept: site } }))] };
  };
  it.each([
    ["left ear", "the left ear"],
    ["หูซ้าย", "the left ear"],
    ["the left ear", "the left ear"],
  ])("treats complete selected %s and target %s wording symmetrically", (text, target) => {
    const { site, inputs } = siteViews(text, undefined, "89644007", target);
    for (const input of inputs) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const english = normalized(input, "en", style), thai = normalized(input, "th", style);
        expect(english).toContain("behind the left ear"); expect(english.split("left ear")).toHaveLength(2);
        expect(thai).toContain("ด้านหลังหูซ้าย"); expect(thai.split("หูซ้าย")).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].site).toEqual({ concept: site });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    ["1290031003", "Structure of left eye proper", "left eye", "ตาซ้าย"],
    ["127949000", "Elbow region structure", "elbow", "ข้อศอก"],
  ])("keeps standard coding display %s as a fallback beside the explicit spatial site", (code, display, target, thaiTarget) => {
    const { site, inputs } = siteViews(undefined, display, code, target, "around");
    for (const input of inputs) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const english = normalized(input, "en", style), thai = normalized(input, "th", style);
        expect(english).toContain("around the " + target); expect(english.split(target)).toHaveLength(2);
        expect(thai).toContain("รอบ" + thaiTarget); expect(thai.split(thaiTarget)).toHaveLength(2);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].site).toEqual({ concept: site });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    ["rash", "ผื่นด้านหลังหูซ้าย"],
    ["left ear only", "เท่านั้น"],
  ])("preserves independently authored %s even beside a standard coding display", (text, thai) => {
    const { site, inputs } = siteViews(text, "Structure of left external ear", "89644007", "the left ear");
    for (const input of inputs) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        expect(normalized(input, "en", style)).toContain(text);
        expect(normalized(input, "th", style)).toContain(thai);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].site).toEqual({ concept: site });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("conditional reason leads after a PRN lead", () => {
  it.each([
    ["1 tab po as needed when ", "the patient has pain behind left ear", "22253000:363698007=89644007", true],
    ["1 tab po prn if ", "the patient has pain at left ear", "22253000:363698007=89644007", false],
    ["1 tab po prn when ", "the patient has pain", "22253000", false],
    ["1 tab po prn เมื่อ ", "มีอาการปวดที่หูซ้าย", "22253000:363698007=89644007", false],
  ] as const)("retains predicate ownership after %s", (lead, reasonText, code, spatial) => {
    const source = lead + reasonText, state = parseClauseState(source, { locale: "en" });
    expect(state.prnReasonLookupRequest?.sourceText).toBe(reasonText);
    const parsed = parseSig(source, { locale: "en" }), before = JSON.stringify(parsed);
    const reason = parsed.fhir[0].asNeededFor![0];
    expect(reason.text).toBe(reasonText);
    expect(reason.coding![0]).toMatchObject({ system: SNOMED, code });
    if (spatial) expect(parseBodySiteSpatialRelationExtension(reason)).toMatchObject({
      relationText: "behind", targetCoding: { code: "89644007" }, sourceText: "behind left ear"
    });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" });
      expect(projected.fhir[0].asNeededFor![0]).toEqual(reason);
      expect(projected.fhir[0].doseAndRate![0].doseQuantity).toMatchObject({ value: 1 });
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });
  it.each(["prn if", "as needed when"])("retains an unknown qualified head after %s", lead => {
    const reasonText = "the patient has unfamiliar pain behind left ear";
    const parsed = parseSig("1 tab po " + lead + " " + reasonText), reason = parsed.fhir[0].asNeededFor![0];
    expect(reason.text).toBe(reasonText); expect(reason.coding).toBeUndefined();
  });
  it("keeps exact provider authority after a consumed conditional lead", () => {
    const text = "the patient has pain behind left ear";
    const parsed = parseSig("1 tab po prn if " + text, { prnReasonMap: {
      [text]: { text, coding: { system: "urn:clinic:symptoms", code: "complete-choice" } }
    } });
    expect(parsed.fhir[0].asNeededFor![0]).toMatchObject({ text, coding: [{ system: "urn:clinic:symptoms", code: "complete-choice" }] });
  });
});


describe("reverse located symptom candidate preference", () => {
  it.each([
    ["left ear is painful", "left ear"],
    ["left ear painful", "left ear"],
    ["behind left ear is painful", "behind left ear"]
  ])("prefers the complete recognized site in %s", (text, site) => {
    const source = "1 tab po when " + text, options = { locale: "en" };
    const request = parseClauseState(source, options).prnReasonLookupRequest!;
    expect(request).toMatchObject({ text, sourceText: text, headCanonical: "pain",
      locativeSiteCanonical: site, locativeSiteCoding: { code: "89644007" } });
    expect(source.slice(request.range!.start, request.range!.end)).toBe(text);
    const parsed = parseSig(source, options), reason = parsed.fhir[0].asNeededFor![0], before = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ system: SNOMED, code: "22253000:363698007=89644007" }] });
    if (site.startsWith("behind")) {
      expect(request.locativeSiteSpatialRelation).toMatchObject({ relationText: "behind", targetCoding: { code: "89644007" } });
      expect(parseBodySiteSpatialRelationExtension(reason)).toMatchObject({ relationText: "behind", targetCoding: { code: "89644007" } });
    }
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]).toEqual(reason);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([false, true])("recognizes a registered site definition with coding=%s", coded => {
    const text = "clinic mark is painful", source = "1 tab po when " + text;
    const options = { locale: "en", siteCodeMap: { "clinic mark": { text: "clinic mark",
      ...(coded ? { coding: { system: SNOMED, code: "89644007", display: "Left ear" } } : {}) } } };
    const request = parseClauseState(source, options).prnReasonLookupRequest!;
    expect(request).toMatchObject({ text, sourceText: text, headCanonical: "pain", locativeSiteCanonical: "clinic mark" });
    expect(source.slice(request.range!.start, request.range!.end)).toBe(text);
    if (coded) expect(request.locativeSiteCoding?.code).toBe("89644007");
    else expect(request.locativeSiteCoding).toBeUndefined();
    const reason = parseSig(source, options).fhir[0].asNeededFor![0];
    expect(reason.text).toBe(text);
    expect(reason.coding?.[0].code).toBe(coded ? "22253000:363698007=89644007" : "22253000");
  });

  it("retains an exact whole-provider definition before reverse candidates", () => {
    const text = "left ear is painful", source = "1 tab po when " + text;
    const options = { locale: "en", prnReasonMap: {
      [text]: { coding: { system: "urn:clinic:symptoms", code: "whole", display: "Selected finding" } },
      "is painful": { coding: { system: "urn:clinic:symptoms", code: "predicate" } }
    } };
    const request = parseClauseState(source, options).prnReasonLookupRequest!;
    expect(request.headCanonical).toBeUndefined();
    expect(request.locativeSiteCanonical).toBeUndefined();
    expect(source.slice(request.range!.start, request.range!.end)).toBe(text);
    expect(parseSig(source, options).fhir[0].asNeededFor![0]).toMatchObject({ text,
      coding: [{ system: "urn:clinic:symptoms", code: "whole" }] });
  });

  it("retains the selected complete predicate beside a resolved site", () => {
    const text = "left ear is painful", source = "1 tab po when " + text;
    const options = { locale: "en", prnReasonMap: {
      "is painful": { coding: { system: "urn:clinic:symptoms", code: "predicate", display: "Selected pain state" } }
    } };
    const request = parseClauseState(source, options).prnReasonLookupRequest!;
    expect(request).toMatchObject({ text, sourceText: text, headCanonical: "is painful", locativeSiteCanonical: "left ear" });
    expect(parseSig(source, options).fhir[0].asNeededFor![0]).toMatchObject({ text,
      coding: [{ system: "urn:clinic:symptoms", code: "predicate" }] });
  });

  it.each(["clinician-marked area is painful", "behind clinician-marked area is painful"])(
    "retains the existing opaque candidate and source when no site resolves: %s", text => {
      const source = "1 tab po when " + text;
      const request = parseClauseState(source, { locale: "en" }).prnReasonLookupRequest!;
      expect(request).toMatchObject({ text, sourceText: text, headCanonical: "pain",
        locativeSiteCanonical: text.replace(/-/, " ").replace(/ painful$/, "") });
      expect(request.locativeSiteCoding).toBeUndefined();
      expect(source.slice(request.range!.start, request.range!.end)).toBe(text);
      expect(parseSig(source, { locale: "en" }).fhir[0].asNeededFor![0]).toMatchObject({ text,
        coding: [{ system: SNOMED, code: "22253000" }] });
    });

  it("does not assign a known symptom to an opaque predicate", () => {
    const text = "left ear is unfamiliar", source = "1 tab po when " + text;
    const request = parseClauseState(source, { locale: "en" }).prnReasonLookupRequest!;
    expect(request).toMatchObject({ text, sourceText: text });
    expect(request.headCanonical).toBeUndefined();
    expect(source.slice(request.range!.start, request.range!.end)).toBe(text);
    const reason = parseSig(source, { locale: "en" }).fhir[0].asNeededFor![0];
    expect(reason.text).toBe(text); expect(reason.coding).toBeUndefined();
  });
});



describe("complete authored site wording before code fallback", () => {
  const siteViews = (text: string, spatial: boolean) => {
    const site = { text, coding: [{ system: SNOMED, code: "89644007" }], ...(spatial ? { extension: [
      buildBodySiteSpatialRelationExtension({ relationText: "behind", targetText: "left ear",
        targetCoding: { system: SNOMED, code: "89644007", display: "Left ear" } })!
    ] } : {}) };
    const shared = { doseAndRate: [{ doseQuantity: { value: 1, unit: "FTU" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"], display: "Topical route" }] },
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    return { site, inputs: [{ ...shared, site }, ...views(wire({ ...shared, site: { concept: site } }))] };
  };
  it.each([
    ["rash on scalp", true], ["rash on scalp", false],
    ["clinician-marked area", true], ["clinician-marked area", false],
  ] as const)("retains complete %s with spatial relation %s", (text, spatial) => {
    const { site, inputs } = siteViews(text, spatial);
    for (const input of inputs) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        for (const locale of ["en", "th"]) {
          const output = normalized(input, locale, style);
          expect(output).toContain(text); expect(output.split(text)).toHaveLength(2);
          if (spatial) expect(output).toContain(locale === "en" ? "behind the left ear" : "ด้านหลังหูซ้าย");
        }
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].site).toEqual({ concept: site });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([["rash", "ผื่นด้านหลังหูซ้าย"], ["left ear only", "เท่านั้น"]])(
    "keeps complete registered wording for %s", (text, thai) => {
      const { inputs } = siteViews(text, true);
      for (const input of inputs) {
        expect(normalized(input, "en")).toContain(text);
        expect(normalized(input, "th")).toContain(thai);
      }
    });
});


describe("registered use conditional reason leads", () => {
  it.each([
    ["use if", "the patient has pain behind left ear", true],
    ["use when", "the patient has pain at left ear", false],
  ] as const)("retains a complete located predicate after %s", (lead, text, spatial) => {
    const source = "1 tab po " + lead + " " + text;
    const parsed = parseSig(source, { locale: "en" }), reason = parsed.fhir[0].asNeededFor![0];
    expect(reason).toMatchObject({ text, coding: [{ system: SNOMED, code: "22253000:363698007=89644007" }] });
    if (spatial) expect(parseBodySiteSpatialRelationExtension(reason)).toMatchObject({
      relationText: "behind", targetCoding: { code: "89644007" }, sourceText: "behind left ear"
    });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), row = projectCanonicalCourse(importCanonicalCourse(input), { locale: "en" }).fhir[0];
      expect(row.asNeededFor![0]).toEqual(reason);
      expect(row.doseAndRate![0].doseQuantity).toMatchObject({ value: 1 });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("retains the dosage site after a complete known use-when symptom", () => {
    const parsed = parseSig("Apply 1 FTU use when itchy to left knee", { locale: "en" });
    expect(parsed.input).toBe("Apply 1 FTU use when itchy to left knee");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.asNeededFor![0].text).toBe("itch");
      expect(row.asNeededFor![0].coding![0].code).toBe("418363000:363698007=82169009");
      expect(row.site?.text).toBe("left knee");
      expect(row.doseAndRate![0].doseQuantity).toMatchObject({ value: 1, unit: "FTU" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["use if", "use when"])("retains unknown predicate wording after %s", lead => {
    const text = "the patient has unfamiliar pain behind left ear";
    const reason = parseSig("1 tab po " + lead + " " + text).fhir[0].asNeededFor![0];
    expect(reason.text).toBe(text); expect(reason.coding).toBeUndefined();
  });
  it("keeps the exact selected whole reason before conditional composition", () => {
    const text = "the patient has pain behind left ear";
    const parsed = parseSig("1 tab po use if " + text, { prnReasonMap: {
      [text]: { text, coding: { system: "urn:clinic:symptoms", code: "complete-choice" } }
    } });
    expect(parsed.fhir[0].asNeededFor![0]).toMatchObject({ text,
      coding: [{ system: "urn:clinic:symptoms", code: "complete-choice" }] });
  });
});


describe("resolved PRN sites before boundary and ellipsis", () => {
  it.each([
    ["difficulty sleeping", "193462001"],
    ["difficulty reading", undefined]
  ])("preserves an independent reason after a located symptom: %s", (text, code) => {
    const source = "1 tab po q6h prn pain at left knee or " + text;
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.asNeededFor).toHaveLength(2);
      expect(row.asNeededFor![0]).toMatchObject({
        text: "pain at left knee", coding: [{ code: "22253000:363698007=82169009" }]
      });
      expect(row.asNeededFor![1].text).toBe(text);
      if (code) expect(row.asNeededFor![1].coding![0].code).toBe(code);
      else expect(row.asNeededFor![1].coding).toBeUndefined();
      expect(normalized(input, "en")).toContain(text);
      expect(normalized(input, "en")).not.toContain("pain at " + text);
    }
    expect(parsed.input).toBe(source);
  });

  it.each([
    ["pain at left knee or right knee", "22253000:363698007=6757004", false],
    ["pain at left ear or behind right ear", "22253000:363698007=25577004", true]
  ] as const)("retains known coordinated anatomy in %s", (text, code, spatial) => {
    const parsed = parseSig("1 tab po q6h prn " + text);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const reasons = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor!;
      expect(reasons).toHaveLength(2);
      expect(reasons[1].coding![0].code).toBe(code);
      if (spatial) expect(parseBodySiteSpatialRelationExtension(reasons[1])).toMatchObject({
        relationText: "behind", targetCoding: { code: "25577004" }
      });
    }
  });

  it("retains coordinated registered anatomy without requiring a selected code", () => {
    const parsed = parseSig("1 tab po q6h prn pain at left knee or clinic target", {
      siteCodeMap: { "clinic target": { text: "clinic target" } }
    });
    const reason = parsed.fhir[0].asNeededFor![1];
    expect(reason.text).toBe("pain at clinic target");
    expect(reason.coding![0].code).toBe("22253000");
  });

  it.each([
    ["when", "unable to sleep"],
    ["if", "unable to sleep"],
    ["prn if", "unable to sleep"],
    ["as needed when", "unable to breathe"],
    ["use when", "unable to sleep"]
  ])("preserves the complete conditional reason after %s: %s", (lead, text) => {
    const source = "1 tab po " + lead + " " + text, parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.asNeededFor![0].text).toBe(text);
      if (text === "unable to sleep") expect(row.asNeededFor![0].coding![0].code).toBe("193462001");
      else expect(row.asNeededFor![0].coding).toBeUndefined();
      expect(row.site).toBeUndefined();
      expect(normalized(input, "en")).toContain(text);
    }
    expect(parsed.input).toBe(source);
  });

  it.each([
    ["left knee", "left knee", false],
    ["behind left ear", "behind left ear", true]
  ] as const)("retains the known dosage-site boundary before %s", (target, site, spatial) => {
    const parsed = parseSig("Apply 1 FTU when itchy to " + target);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.asNeededFor![0].text).toBe("itch");
      expect(row.site?.text).toBe(site);
      if (spatial) expect(parseBodySiteSpatialRelationExtension(row.site)).toMatchObject({
        relationText: "behind", targetCoding: { code: "89644007" }
      });
      expect(row.doseAndRate![0].doseQuantity).toMatchObject({ value: 1, unit: "FTU" });
    }
  });

  it("retains a configured dosage-site boundary", () => {
    const parsed = parseSig("Apply 1 FTU when itchy to clinic target", {
      siteCodeMap: { "clinic target": { text: "clinic target" } }
    });
    expect(parsed.fhir[0].asNeededFor![0].text).toBe("itch");
    expect(parsed.fhir[0].site?.text).toBe("clinic target");
  });

  it.each([
    ["1 tab po when unable to sleep", "unable to sleep"],
    ["1 tab po prn pain at left knee or difficulty sleeping", "difficulty sleeping"]
  ])("keeps exact complete provider authority in %s", (source, text) => {
    const parsed = parseSig(source, { prnReasonMap: {
      [text]: { text, coding: { system: "urn:clinic:reason", code: "chosen" } }
    } });
    const reasons = parsed.fhir[0].asNeededFor!;
    expect(reasons[reasons.length - 1]).toMatchObject({ text,
      coding: [{ system: "urn:clinic:reason", code: "chosen" }] });
  });
});


describe("connectorless PRN existing partial and resolved sites", () => {
  it.each([
    ["1 tab po prn pain behind left ear", "89644007", "22253000:363698007=89644007", "pain behind left ear"],
    ["1 tab po เมื่อปวดเข่าซ้าย", "82169009", "22253000:363698007=82169009", "ปวดเข่าซ้าย"],
    ["1 tab po เมื่อคันหูซ้าย", "89644007", "418363000:363698007=89644007", "คันหูซ้าย"]
  ])("retains the existing connectorless interpretation in %s", (source, siteCode, reasonCode, authoredReason) => {
    const request = parseClauseState(source).prnReasonLookupRequest!;
    expect(request.sourceText).toBe(authoredReason);
    expect(request.locativeSiteCoding?.code).toBe(siteCode);
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const reason = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0];
      expect(reason.text).toBe(authoredReason);
      expect(reason.coding![0].code).toBe(reasonCode);
    }
  });

  it("retains an explicitly located opaque site without inventing a code", () => {
    const text = "pain at clinician-marked area", source = "1 tab po prn " + text;
    const request = parseClauseState(source).prnReasonLookupRequest!;
    expect(request.headCanonical).toBe("pain");
    expect(request.locativeSiteCanonical).toBe("clinician marked area");
    expect(request.locativeSiteCoding).toBeUndefined();
    expect(parseSig(source).fhir[0].asNeededFor![0]).toMatchObject({
      text, coding: [{ code: "22253000" }]
    });
  });
});


describe("registered articles in located PRN anatomy", () => {
  it.each([
    ["pain at the left knee", "left knee", "82169009", "ปวดที่เข่าซ้าย"],
    ["pain in the left ear", "left ear", "89644007", "ปวดที่หูซ้าย"],
    ["pain in the right knee", "right knee", "6757004", "ปวดที่เข่าขวา"],
    ["pain at the left knee only", "left knee only", "82169009", "ปวดที่เข่าซ้ายเท่านั้น"],
    ["the left knee pain", "left knee", "82169009", "ปวดที่เข่าซ้าย"]
  ])("retains complete source and known anatomy in %s", (text, site, siteCode, thai) => {
    const source = "1 tab po q6h prn " + text;
    const request = parseClauseState(source).prnReasonLookupRequest!;
    expect(request).toMatchObject({ text, sourceText: text, headCanonical: "pain",
      locativeSiteCanonical: site, locativeSiteCoding: { code: siteCode } });
    expect(source.slice(request.range!.start, request.range!.end)).toBe(text);
    const parsed = parseSig(source), reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ system: SNOMED, code: "22253000:363698007=" + siteCode }] });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const style of ["short", "long"] as const) {
        const th = normalized(input, "th", style);
        expect(th).toContain(thai); expect(th.split(thai)).toHaveLength(2);
        expect(th).not.toContain(text);
        expect(normalized(input, "en", style)).toContain(text);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains the registered article in an inherited known-site reason", () => {
    const source = "1 tab po q6h prn pain at left knee or the right knee";
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    const reasons = parsed.fhir[0].asNeededFor!;
    expect(reasons).toMatchObject([
      { text: "pain at left knee", coding: [{ code: "22253000:363698007=82169009" }] },
      { text: "pain at the right knee", coding: [{ code: "22253000:363698007=6757004" }] }
    ]);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const th = normalized(input, "th");
      expect(th).toContain("ปวดที่เข่าซ้าย"); expect(th).toContain("ปวดที่เข่าขวา");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor).toEqual(reasons);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["pain at the left knee", "22253000:363698007=82169009", "ปวดที่เข่าซ้าย"],
    ["pain at the left knee only", "22253000:363698007=82169009", "ปวดที่เข่าซ้ายเท่านั้น"],
    ["itch on the right arm", "418363000:363698007=(53120007:272741003=24028007)", "คันที่แขนขวา"],
    ["itch on the right upper arm", "418363000:363698007=368209003", "คันที่ต้นแขนขวา"]
  ])("translates the complete typed wire wording %s", (text, code, thai) => {
    const source = wire({ ...oral, asNeededFor: [{ text, coding: [{ system: SNOMED, code }] }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        expect(normalized(input, "th", style)).toContain(thai);
        expect(normalized(input, "th", style).split(thai)).toHaveLength(2);
        expect(normalized(input, "en", style)).toContain(text);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]).toMatchObject({ text, coding: [{ code }] });
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each(["pain at the clinician-marked area", "pain at the unfamiliar left knee"])(
    "preserves an opaque or qualified unresolved site in %s", text => {
      const parsed = parseSig("1 tab po prn " + text), saved = JSON.stringify(parsed);
      expect(parsed.fhir[0].asNeededFor![0]).toMatchObject({ text, coding: [{ code: "22253000" }] });
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
        for (const locale of ["en", "th"]) expect(normalized(input, locale)).toContain(text);
      expect(JSON.stringify(parsed)).toBe(saved);
    });

  it("preserves the exact complete reason provider before article interpretation", () => {
    const text = "pain at the left knee", thai = "อาการที่คลินิกเลือก";
    const parsed = parseSig("1 tab po prn " + text, { locale: "en", prnReasonMap: {
      [text]: { text, coding: { system: "urn:clinic:reason", code: "selected" }, i18n: { th: thai } }
    } });
    expect(parsed.fhir[0].asNeededFor![0]).toMatchObject({ text, coding: [{ system: "urn:clinic:reason", code: "selected" }] });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input, "th")).toContain(thai);
      expect(normalized(input, "th")).not.toContain("เข่าซ้าย");
    }
  });

  it("preserves an exact selected site definition including its article", () => {
    const text = "pain at the clinic target";
    const options = { siteCodeMap: {
      "the clinic target": { text: "selected clinic target", coding: { system: SNOMED, code: "82169009", display: "Selected clinic target" } },
      "clinic target": { text: "other clinic target", coding: { system: SNOMED, code: "6757004", display: "Other clinic target" } }
    } };
    const request = parseClauseState("1 tab po prn " + text, options).prnReasonLookupRequest!;
    expect(request).toMatchObject({ text, sourceText: text, locativeSiteCanonical: "selected clinic target", locativeSiteCoding: { code: "82169009" } });
    const parsed = parseSig("1 tab po prn " + text, options);
    expect(parsed.fhir[0].asNeededFor![0]).toMatchObject({ text, coding: [{ code: "22253000:363698007=82169009" }] });
  });
});


describe("registered articles in spatial and partitive anatomy", () => {
  it.each([
    ["pain behind the left ear", "behind", "89644007", "ปวดด้านหลังหูซ้าย"],
    ["pain behind the left ear only", "behind", "89644007", "ปวดด้านหลังหูซ้ายเท่านั้น"],
    ["pain below the left knee", "below", "82169009", "ปวดใต้เข่าซ้าย"],
    ["pain at the back of the left knee", "back", "82169009", "ปวดด้านหลังเข่าซ้าย"]
  ])("retains the full reason and coded spatial target in %s", (text, relation, siteCode, thai) => {
    const parsed = parseSig("1 tab po q6h prn " + text, { locale: "en" });
    const reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ code: "22253000:363698007=" + siteCode }] });
    expect(parseBodySiteSpatialRelationExtension(reason)).toMatchObject({ relationText: relation, targetCoding: { code: siteCode },
      sourceText: text.slice((text.startsWith("pain at ") ? "pain at " : "pain ").length) });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const style of ["short", "long"] as const) {
        const th = normalized(input, "th", style);
        expect(th).toContain(thai); expect(th.split(thai)).toHaveLength(2);
        expect(th).not.toContain(text);
        expect(normalized(input, "en", style)).toContain(text);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains the second registered spatial target under an inherited symptom", () => {
    const parsed = parseSig("1 tab po q6h prn pain behind left ear or behind the right ear", { locale: "en" });
    const saved = JSON.stringify(parsed), reasons = parsed.fhir[0].asNeededFor!;
    expect(reasons).toHaveLength(2);
    expect(reasons[1].coding![0].code).toBe("22253000:363698007=25577004");
    expect(parseBodySiteSpatialRelationExtension(reasons[1])).toMatchObject({
      relationText: "behind", targetCoding: { code: "25577004" }
    });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const th = normalized(input, "th");
      expect(th).toContain("ปวดด้านหลังหูซ้าย"); expect(th).toContain("ปวดด้านหลังหูขวา");
      expect(th.split("หูขวา")).toHaveLength(2);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["behind the left ear", "the back of the left knee"])(
    "realizes a supplied spatial phrase %s across fresh wire views", location => {
      const ear = location.startsWith("behind"), text = "pain " + (ear ? "" : "at ") + location;
      const relation = { relationText: ear ? "behind" : "back", targetText: ear ? "left ear" : "left knee",
        targetCoding: { system: SNOMED, code: ear ? "89644007" : "82169009" } };
      const source = wire({ ...oral, asNeededFor: [{ text,
        coding: [{ system: SNOMED, code: "22253000:363698007=" + relation.targetCoding.code }],
        extension: [buildBodySiteSpatialRelationExtension(relation)!]
      }] });
      const saved = JSON.stringify(source), thai = ear ? "ปวดด้านหลังหูซ้าย" : "ปวดด้านหลังเข่าซ้าย";
      for (const input of views(source)) {
        expect(normalized(input, "th")).toContain(thai);
        expect(normalized(input, "th").split(thai)).toHaveLength(2);
        expect(normalized(input, "en")).toContain(text);
      }
      expect(JSON.stringify(source)).toBe(saved);
    });

  it("preserves exact configured whole and target matches before grammatical articles", () => {
    const complete = resolveBodySitePhrase("behind the left ear", {
      "behind the left ear": { text: "clinic selected location", coding: { system: "urn:clinic:anatomy", code: "whole" } }
    })!;
    expect(complete).toMatchObject({ displayText: "clinic selected location", coding: { code: "whole" } });
    const selected = resolveBodySitePhrase("behind the clinic target", {
      "the clinic target": { text: "selected target", coding: { system: SNOMED, code: "89644007" } },
      "clinic target": { text: "other target", coding: { system: SNOMED, code: "25577004" } }
    })!;
    expect(selected.spatialRelation).toMatchObject({ targetCoding: { code: "89644007" } });
  });

  it.each(["behind the clinician-marked area", "behind the unfamiliar left ear", "back of the unfamiliar left knee"])(
    "retains the complete unresolved target in %s", location => {
      const site = resolveBodySitePhrase(location)!;
      expect(site.spatialRelation?.targetCoding).toBeUndefined();
      expect(site.spatialRelation?.sourceText).toBe(location);
      expect(site.spatialRelation?.targetText).toContain("the ");
      const text = "pain " + location;
      const parsed = parseSig("1 tab po prn " + text, { locale: "en" });
      expect(parsed.fhir[0].asNeededFor![0].text).toBe(text);
      expect(parsed.fhir[0].asNeededFor![0].coding![0].code).toBe("22253000");
    });
});


describe("complete registered anatomical features after articles", () => {
  it("retains incomplete article constituents as opaque without recursive admission", () => {
    for (const text of ["the", "the the"]) {
      const site = resolveBodySitePhrase(text)!;
      expect(site.displayText).toBe(text);
      expect(site.features).toMatchObject({ kind: "nominal", text, canonical: text });
      expect(site.coding).toBeUndefined();
      expect(site.spatialRelation).toBeUndefined();
    }
  });


  it.each([
    ["under", "left eyelid", "80243003", "ปวดใต้เปลือกตาด้านซ้าย"],
    ["under", "right eyelid", "80243003", "ปวดใต้เปลือกตาด้านขวา"],
    ["inside", "left cheek", "60819002", "ปวดในแก้มด้านซ้าย"],
    ["behind", "left neck", "45048000", "ปวดด้านหลังคอด้านซ้าย"],
    ["inside", "left lip", "48477009", "ปวดในริมฝีปากด้านซ้าย"]
  ])("preserves the complete %s %s target when its article is present", (relation, target, code, thai) => {
    const bare = resolveBodySitePhrase(relation + " " + target)!;
    const location = relation + " the " + target, withArticle = resolveBodySitePhrase(location)!;
    expect(bare.spatialRelation).toMatchObject({ targetText: target, targetCoding: { code } });
    expect(withArticle.features).toEqual(bare.features);
    expect(withArticle.spatialRelation).toMatchObject({
      relationText: relation, targetText: target, targetCoding: { code }, sourceText: location
    });
    const text = "pain " + location;
    const parsed = parseSig("1 tab po q6h prn " + text, { locale: "en" });
    const reason = parsed.fhir[0].asNeededFor![0], saved = JSON.stringify(parsed);
    expect(reason).toMatchObject({ text, coding: [{ code: "22253000:363698007=" + code }] });
    expect(parseBodySiteSpatialRelationExtension(reason)).toMatchObject({ targetText: target, targetCoding: { code }, sourceText: location });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const style of ["short", "long"] as const) {
        expect(normalized(input, "en", style)).toContain(text);
        const th = normalized(input, "th", style);
        expect(th).toContain(thai); expect(th.split(thai)).toHaveLength(2);
        expect(th).not.toContain(text);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["lower eyelid", "left lower eyelid"])(
    "retains deliberately uncoded finer structure for %s without borrowing its whole code", target => {
      const bare = resolveBodySitePhrase("inside " + target)!;
      const withArticle = resolveBodySitePhrase("inside the " + target)!;
      expect(bare.features).toMatchObject({ kind: "locative", target: { kind: "partitive" } });
      expect(withArticle.features).toEqual(bare.features);
      expect(bare.spatialRelation?.targetCoding).toBeUndefined();
      expect(withArticle.spatialRelation).toMatchObject({ targetText: target, sourceText: "inside the " + target });
      expect(withArticle.spatialRelation?.targetCoding).toBeUndefined();
    });

  it("preserves independent fresh-wire lateralized target wording", () => {
    const text = "pain under the left eyelid";
    const source = wire({ ...oral, asNeededFor: [{ text,
      coding: [{ system: SNOMED, code: "22253000:363698007=80243003" }],
      extension: [buildBodySiteSpatialRelationExtension({
        relationText: "under", targetText: "left eyelid",
        targetCoding: { system: SNOMED, code: "80243003" }
      })!]
    }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const th = normalized(input, "th");
      expect(th).toContain("ปวดใต้เปลือกตาด้านซ้าย");
      expect(th.split("ด้านซ้าย")).toHaveLength(2);
      expect(normalized(input, "en")).toContain(text);
      expect(parseBodySiteSpatialRelationExtension(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]))
        .toMatchObject({ targetText: "left eyelid", targetCoding: { code: "80243003" } });
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("keeps exact configured target and unknown-qualified target authority", () => {
    const configured = resolveBodySitePhrase("under the left eyelid", {
      "the left eyelid": { text: "selected target", coding: { system: "urn:clinic:anatomy", code: "selected" } }
    })!;
    expect(configured.spatialRelation).toMatchObject({ targetCoding: { system: "urn:clinic:anatomy", code: "selected" } });
    const opaque = resolveBodySitePhrase("under the unfamiliar left eyelid")!;
    expect(opaque.features).toMatchObject({ kind: "locative", target: { kind: "nominal", text: "the unfamiliar left eyelid" } });
    expect(opaque.spatialRelation).toMatchObject({ targetText: "the unfamiliar left eyelid", sourceText: "under the unfamiliar left eyelid" });
    expect(opaque.spatialRelation?.targetCoding).toBeUndefined();
  });
});

describe("independent finding-site and administration-target scope", () => {
  it.each([
    { text: "pain", reasonSite: "82169009", application: "left knee", expected: "pain at left knee", longReason: "pain" },
    { text: "severe pain", reasonSite: "82169009", application: "left knee", expected: "severe pain at left knee", longReason: "severe pain" },
    { text: "pain", reasonSite: "82169009", application: "right knee", expected: "pain at left knee", longReason: "pain at left knee" },
    { text: "pain at left knee", reasonSite: "82169009", application: "left knee", expected: "pain at left knee", longReason: "pain at left knee" },
    { text: "severe left heel pain", reasonSite: "22335008", application: "left foot", expected: "severe left heel pain", longReason: "severe left heel pain" }
  ])("keeps reason-owned anatomy beside $application for $text", fixture => {
    const reason = { text: fixture.text, coding: [{ system: SNOMED,
      code: "22253000:363698007=" + fixture.reasonSite }] };
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { concept: { text: fixture.application } }, asNeededFor: [reason] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      expect(normalized(input, "en", "short")).toContain("PRN " + fixture.expected);
      expect(normalized(input, "en")).toContain("as needed for " + fixture.longReason + " to the " + fixture.application);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" }))
        .toContain("as needed for " + fixture.expected);
      const part = normalized(input, "en", "short").split("PRN ")[1];
      expect(part).toBe(fixture.expected);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]).toEqual(reason);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("keeps reason-owned anatomy when the site is an earlier direct object", () => {
    const reason = { text: "itch", coding: [{ system: SNOMED, code: "418363000:363698007=82169009" }] };
    const source = wire({ method: { text: "Wash" }, site: { concept: { text: "left knee" } },
      asNeededFor: [reason] });
    for (const input of views(source)) {
      expect(normalized(input)).toBe("Wash the left knee as needed for itch at left knee.");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0]).toEqual(reason);
    }
  });

  it.each([
    { site: "both heels", thai: "ส้นเท้าทั้งสองข้าง", unit: "pump", allocation: "per-target", scope: true, total: 4 },
    { site: "both soles", thai: "ฝ่าเท้าทั้งสองข้าง", unit: "pump", allocation: "per-target", scope: true, total: 4 },
    { site: "both eyes", thai: "ตาข้างละ", each: "each eye", unit: "drop", allocation: "per-target", scope: false, total: 4 },
    { site: "both ears", thai: "หูข้างละ", each: "each ear", unit: "drop", allocation: "per-target", scope: false, total: 4 },
    { site: "both knees", thai: "เข่าข้างละ", each: "each of the knees", unit: "pump", allocation: "per-target", scope: false, total: 4 },
    { site: "both knees", thai: "เข่าทั้งสองข้าง", unit: "g", scope: false, total: 2 },
    { site: "both ankles", thai: "ข้อเท้าข้างละ", each: "each of the ankles", unit: "pump", allocation: "per-target", scope: false, total: 4 },
    { site: "both ankles", thai: "ข้อเท้าทั้งสองข้าง", unit: "g", scope: false, total: 2 },
    { site: "both breasts", thai: "เต้านมข้างละ", each: "each of the breasts", unit: "pump", allocation: "per-target", scope: false, total: 4 },
    { site: "both elbows", thai: "ข้อศอกข้างละ", each: "each of the elbows", unit: "pump", allocation: "per-target", scope: false, total: 4 },
    { site: "both heels", thai: "ส้นเท้าทั้งสองข้าง", unit: "g", scope: false, total: 2 },
    { site: "both soles", thai: "ฝ่าเท้าทั้งสองข้าง", unit: "g", scope: false, total: 2 },
    { site: "both nostrils", thai: "รูจมูกข้างละ", unit: "pump", allocation: "per-target", scope: false, total: 4 }
  ])("retains one $unit per target at $site when its catalog already knows the count", fixture => {
    const quantity = { value: 1, unit: fixture.unit };
    const source = wire({ doseAndRate: [{ doseQuantity: quantity }],
      site: { concept: { text: fixture.site } },
      ...(fixture.allocation ? { modifierExtension: [{
        url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: fixture.allocation
      }] } : {}),
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "en", style);
        expect(text).toContain("1 " + fixture.unit);
        expect(text.includes("per administration target")).toBe(fixture.scope);
        if (fixture.scope) expect(text).toContain(fixture.site + " (per administration target)");
        if (fixture.site === "both nostrils") expect(text).toContain("each nostril");
        if (fixture.each) expect(text).toContain(fixture.each);
        expect(text).not.toContain("across 2 sites");
        const thai = normalized(input, "th", style);
        expect(thai).toContain(fixture.thai);
        expect(thai.includes("แต่ละจุด")).toBe(fixture.scope);
        if (fixture.scope) expect(thai).toContain(fixture.thai + " (แต่ละจุด)");
        expect(thai).not.toContain("รวม 2 จุด");
      }
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(fixture.total);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir[0].doseAndRate![0].doseQuantity).toEqual(quantity);
      expect(projected.fhir[0].site?.text).toBe(fixture.site);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    { text: "both eyes", thai: "ตาข้างละ", count: 3, enScope: "each eye (across 3 sites)", thScope: "ตาข้างละ (รวม 3 จุด)" },
    { text: "clinician-marked area", thai: "clinician-marked area", count: 2,
      enScope: "clinician-marked area (per administration target; across 2 sites)",
      thScope: "clinician-marked area (แต่ละจุด; รวม 2 จุด)" }
  ])("keeps independent scope explicit for $text with $count targets", fixture => {
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      modifierExtension: [{ url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: "per-target" }],
      site: { concept: { text: fixture.text, coding: [{ system: SNOMED, code: "40638003" }],
        extension: [{ url: "urn:ezmedicationinput:body-site-administration-target-count", valueInteger: fixture.count }] } },
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "en", style);
        expect(text).toContain(fixture.enScope);
        expect(normalized(input, "th", style)).toContain(fixture.thScope);
      }
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(2 * fixture.count);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component![0].site)
        .toEqual(source.step[0].component[0].site);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });


  it.each([
    { source: "Apply 1 pump to both knees daily", thai: "เข่าข้างละ", each: "each of the knees", scope: false, total: 4 },
    { source: "Apply 1 g to both knees daily", thai: "เข่าทั้งสองข้าง", scope: false, total: 2 },
    { source: "Apply 1 pump to both elbows daily", thai: "ข้อศอกข้างละ", each: "each of the elbows", scope: false, total: 4 },
    { source: "Apply 1 pump to both heels daily", thai: "ส้นเท้าทั้งสองข้าง", scope: true, total: 4 },
    { source: "Apply 1 g to both heels daily", thai: "ส้นเท้าทั้งสองข้าง", scope: false, total: 2 }
  ])("keeps parsed target scope through native and fresh wire previews: $source", fixture => {
    const parsed = parseSig(fixture.source, { locale: "th", realizationMode: "normalized" });
    expect(parsed.longText).toContain(fixture.thai);
    expect(parsed.longText.includes("แต่ละจุด")).toBe(fixture.scope);
    expect(parsed.longText).not.toContain("รวม 2 จุด");
    const native = parsed.meta.canonical.course!;
    const projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const en = normalized(input, "en", style), th = normalized(input, "th", style);
        expect(en.includes("per administration target")).toBe(fixture.scope);
        if (fixture.each) expect(en).toContain(fixture.each);
        expect(th.includes("แต่ละจุด")).toBe(fixture.scope);
        expect(th).toContain(fixture.thai);
        expect(en).not.toContain("across 2 sites");
        expect(th).not.toContain("รวม 2 จุด");
      }
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(fixture.total);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(fixture.source);
  });

});

describe("administration delay before independent advice", () => {
  it("keeps a fresh R6 elapsed delay relative across the spring-forward gap", () => {
    const source = wire({ ...oral, timing: { repeat: {
      frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["01:30:00"]
    } }, modifierExtension: [{ url: ADMINISTRATION_OFFSET_EXTENSION_URL,
      valueQuantity: { value: 60, code: "min" } }] });
    const before = JSON.stringify(source);
    for (const input of views(source)) {
      const en = normalized(input, "en"), th = normalized(input, "th");
      expect(en).toContain("1:30 am");
      expect(en).toContain("60 minutes later each time");
      expect(en).not.toContain("2:30 am");
      expect(th).toContain("01:30");
      expect(th).toContain("ช้ากว่าเวลาเดิมแต่ละครั้ง 60 นาที");
      expect(nextDueDoses(input, { orderedAt: "2026-03-08T00:00:00-05:00",
        from: "2026-03-08T00:00:00-05:00", timeZone: "America/New_York", limit: 1 }))
        .toEqual(["2026-03-08T03:30:00-04:00"]);
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(retained.timing?.repeat?.timeOfDay).toEqual(["01:30:00"]);
      expect(retained.modifierExtension).toEqual(source.step[0].component[0].modifierExtension);
    }
    expect(JSON.stringify(source)).toBe(before);
  });
  const warning = { text: "Do not crush" };
  const cases = [
    { name: "elapsed delay", minutes: 30, clocks: undefined, shownClocks: { en: [], th: [] },
      en: "30 minutes later each time", th: "ช้ากว่าเวลาเดิมแต่ละครั้ง 30 นาที" },
    { name: "next-day clock", minutes: 30, clocks: ["23:45:00"], shownClocks: { en: ["11:45 pm"], th: ["23:45"] },
      en: "30 minutes later each time", th: "ช้ากว่าเวลาเดิมแต่ละครั้ง 30 นาที" },
    { name: "previous-day clock", minutes: -30, clocks: ["00:15:00"], shownClocks: { en: ["12:15 am"], th: ["00:15"] },
      en: "30 minutes earlier each time", th: "เร็วกว่าเวลาเดิมแต่ละครั้ง 30 นาที" },
    { name: "mixed-day clocks", minutes: 30, clocks: ["08:00:00", "23:45:00"], shownClocks: { en: ["8:00 am", "11:45 pm"], th: ["08:00", "23:45"] },
      en: "30 minutes later each time", th: "ช้ากว่าเวลาเดิมแต่ละครั้ง 30 นาที" },
    { name: "same-day clock", minutes: 30, clocks: ["08:00:00"], shownClocks: { en: ["8:00 am"], th: ["08:00"] },
      en: "30 minutes later each time", th: "ช้ากว่าเวลาเดิมแต่ละครั้ง 30 นาที" },
    { name: "zero delay", minutes: 0, clocks: ["08:00:00"], shownClocks: { en: ["8:00 am"], th: ["08:00"] }, en: undefined, th: undefined }
  ];
  it.each(cases)("keeps $name on the administration across native and fresh projections", fixture => {
    for (const advice of [false, true]) {
      const offset = { url: ADMINISTRATION_OFFSET_EXTENSION_URL, valueQuantity: { value: fixture.minutes, code: "min" } };
      const source = wire({ ...oral, modifierExtension: [offset],
        ...(fixture.clocks ? { timing: { repeat: { timeOfDay: fixture.clocks } } } : {}),
        ...(advice ? { additionalInstruction: [warning] } : {}) });
      const before = JSON.stringify(source);
      for (const input of views(source)) {
        for (const locale of ["en", "th"] as const) {
          const long = normalized(input, locale);
          const note = fixture[locale];
          const primary = long.split(". ")[0];
          if (note) {
            expect(primary).toContain("(" + note + ")");
            expect(long.split(note)).toHaveLength(2);
            expect(normalized(input, locale, "short")).toContain("(" + note + ")");
          } else {
            expect(long).not.toContain("each time");
            expect(long).not.toContain("แต่ละครั้ง");
          }
          for (const clock of fixture.shownClocks[locale]) expect(primary).toContain(clock);
          if (advice) {
            expect(long).toMatch(/\. (?:Do not crush|ห้ามบด)\.$/);
            expect(long.split(/Do not crush|ห้ามบด/)).toHaveLength(2);
          }
        }
        const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
        expect(projected.modifierExtension).toContainEqual(offset);
        expect(projected.doseAndRate).toEqual(oral.doseAndRate);
        expect(projected.additionalInstruction).toEqual(advice ? [warning] : undefined);
        expect(projected.timing?.repeat?.timeOfDay).toEqual(fixture.clocks);
      }
      expect(JSON.stringify(source)).toBe(before);
    }
  });

  it("keeps the complete custom long callback and its default/context contract", () => {
    const source = wire({ ...oral, additionalInstruction: [warning], modifierExtension: [{
      url: ADMINISTRATION_OFFSET_EXTENSION_URL, valueQuantity: { value: 30, code: "min" }
    }] });
    for (const input of views(source)) {
      let calls = 0;
      const rendered = formatSig(input, "long", { locale: "en", i18n: {
        formatLong(context) {
          calls++;
          expect(context.clause.schedule?.administrationOffsetMinutes).toBe(30);
          expect(context.clause.additionalInstructions).toEqual([expect.objectContaining({ text: "Do not crush" })]);
          expect(context.defaultText).toBe("Use 1 tablet (30 minutes later each time). Do not crush.");
          expect(context.formatDefault("long")).toBe(context.defaultText);
          expect(context.formatDefault("short")).toBe("1 tab (30 minutes later each time).");
          return "Provider owns the complete instruction.";
        }
      } });
      expect(rendered).toBe("Provider owns the complete instruction.");
      expect(calls).toBe(1);
    }
  });
});

describe("delayed advice-only and current clock realization", () => {
  const offset = { url: ADMINISTRATION_OFFSET_EXTENSION_URL, valueQuantity: { value: 30, code: "min" } };
  const notes = { en: "30 minutes later each time", th: "ช้ากว่าเวลาเดิมแต่ละครั้ง 30 นาที" };
  it.each(["additional instruction", "translated additional instruction", "instruction graph"])("retains the administration delay before %s without a dose", kind => {
    const graph = parseSig("Do not crush").meta.canonical.clauses[0].instructionGraph!;
    const translated = kind === "translated additional instruction";
    const raw = kind === "additional instruction";
    const component: FhirR6Dosage = { modifierExtension: [offset],
      ...(kind === "instruction graph" ? { extension: [buildInstructionGraphExtension(graph)!] }
        : { additionalInstruction: [{ text: "Do not crush",
          ...(translated ? { _text: buildTranslationPrimitiveElement({ th: "ห้ามบดเม็ดยา" }) } : {}) }] }) };
    const source = wire(component), saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const locale of ["en", "th"] as const) {
        // Free text is not a selected prohibition. Only the graph licenses
        // terminology, and an explicit translation retains its own wording.
        const note = notes[locale];
        const warning = locale === "en" || raw ? "Do not crush" : translated ? "ห้ามบดเม็ดยา" : "ห้ามบด";
        expect(hasUntranslatedText(input, locale)).toBe(raw || translated && locale === "en");
        for (const realizationMode of ["normalized", "roundtrip"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode });
          expect(text.endsWith(". " + warning + ".")).toBe(true);
          expect(text.split(/Do not crush|ห้ามบด/u)).toHaveLength(2);
          expect(text.split(". ")[0]).toContain("(" + note + ")");
          expect(text.split(note)).toHaveLength(2);
          expect(text.split(warning)).toHaveLength(2);
          expect(text.indexOf(note)).toBeLessThan(text.indexOf(warning));
          expect(formatSig(input, "short", { locale, realizationMode })).toContain("(" + note + ")");
        }
      }
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(retained.modifierExtension).toContainEqual(offset);
      expect(retained.doseAndRate).toBeUndefined();
      if (component.additionalInstruction) expect(retained.additionalInstruction).toEqual(component.additionalInstruction);
      else expect(retained.additionalInstruction).toMatchObject([{ text: "Do not crush" }]);
      if (component.extension) expect(parseInstructionGraphExtension(retained.extension)).toEqual(graph);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    { locale: "en", source: "Take 1 tablet at 08:00; do not crush", clocks: ["08:00:00"], shown: "8:00 am", note: "30 minutes later each time" },
    { locale: "en", source: "Take 1 tablet at 23:45; do not crush", clocks: ["23:45:00"], shown: "11:45 pm", note: "30 minutes later each time" },
    { locale: "th", source: "รับประทาน 1 เม็ด เวลา 08:00 ห้ามบด", clocks: ["08:00:00"], shown: "08:00", note: "ช้ากว่าเวลาเดิมแต่ละครั้ง 30 นาที" },
    { locale: "th", source: "รับประทาน 1 เม็ด เวลา 23:45 ห้ามบด", clocks: ["23:45:00"], shown: "23:45", note: "ช้ากว่าเวลาเดิมแต่ละครั้ง 30 นาที" }
  ])("keeps authored $locale $shown clocks and elapsed delay beside a supplied source graph", fixture => {
    const graph = parseSig(fixture.source, { locale: fixture.locale }).meta.canonical.clauses[0].instructionGraph!;
    const source = wire({ ...oral, timing: { repeat: { timeOfDay: fixture.clocks } },
      modifierExtension: [offset], extension: [buildInstructionGraphExtension(graph)!] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const text = formatSig(input, "long", { locale: fixture.locale, realizationMode });
        expect(text.split(". ")[0]).toContain(fixture.shown);
        if (fixture.note) expect(text.split(". ")[0]).toContain("(" + fixture.note + ")");
        expect(text.split(fixture.locale === "en" ? "Do not crush" : "ห้ามบด")).toHaveLength(2);
      }
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(retained.timing?.repeat?.timeOfDay).toEqual(fixture.clocks);
      expect(retained.modifierExtension).toContainEqual(offset);
      expect(parseInstructionGraphExtension(retained.extension)).toEqual(graph);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("retains the complete provider callback and original delay context for advice-only input", () => {
    const source = wire({ modifierExtension: [offset], additionalInstruction: [{ text: "Do not crush" }] });
    for (const input of views(source)) {
      let calls = 0;
      const text = formatSig(input, "long", { locale: "en", realizationMode: "roundtrip", i18n: {
        formatLong(context) {
          calls++;
          expect(context.clause.schedule?.administrationOffsetMinutes).toBe(30);
          expect(context.clause.additionalInstructions?.[0].text).toBe("Do not crush");
          expect(context.defaultText).toBe("Use the medication (30 minutes later each time). Do not crush.");
          expect(context.formatDefault("long")).toBe(context.defaultText);
          expect(context.formatDefault("short")).toBe("(30 minutes later each time).");
          return "Provider owns the complete delayed direction.";
        }
      } });
      expect(text).toBe("Provider owns the complete delayed direction.");
      expect(calls).toBe(1);
    }
  });
});

describe("Thai independent finding-site and administration-target scope", () => {
  const reasonAt = (text: string, site: string) => ({ text,
    coding: [{ system: SNOMED, code: "22253000:363698007=" + site }] });
  it.each([
    { site: "left knee", code: "82169009", target: "เข่าซ้าย", shared: true },
    { site: "left knee", code: "72696002", target: "เข่า", shared: false },
    { site: "right knee", code: "82169009", target: "เข่าซ้าย", shared: false },
    { site: "left heel", code: "22335008", target: "เท้าซ้าย", shared: false }
  ])("retains finding $code independently of administration at $site", fixture => {
    const reason = reasonAt("pain", fixture.code);
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { concept: { text: fixture.site } }, asNeededFor: [reason] });
    const saved = JSON.stringify(source), expected = "ปวดที่" + fixture.target;
    for (const input of views(source)) {
      expect(normalized(input, "th", "short").split("ใช้เมื่อ")[1]).toBe(expected);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "roundtrip" }))
        .toContain("ใช้เมื่อ" + expected);
      const long = normalized(input, "th");
      if (fixture.shared) expect(long).toContain("ใช้เมื่อปวด ที่เข่าซ้าย");
      else expect(long).toContain("ใช้เมื่อ" + expected + " ");
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(retained.site).toEqual(source.step[0].component[0].site);
      expect(retained.asNeededFor).toEqual([reason]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([false, true])("retains the reason site when washing already places its target first (rich=%s)", rich => {
    const reason = { text: "itch", coding: [{ system: SNOMED, code: "418363000:363698007=82169009" }] };
    const graph = rich ? parseSig("Wash the left knee with water").meta.canonical.clauses[0].instructionGraph : undefined;
    const source = wire({ method: { text: "Wash" }, site: { concept: { text: "left knee" } },
      asNeededFor: [reason], ...(graph ? { extension: [buildInstructionGraphExtension(graph)!] } : {}) });
    const saved = JSON.stringify(source);
    if (rich) expect(graph?.actions.length).toBeGreaterThan(0);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "th", style);
        expect(text).toContain("คันที่เข่าซ้าย");
        if (rich && style === "long") {
          // The registered complete Site now translates through the shared
          // action owner; the independent finding still needs its own anatomy.
          expect(text).toContain("ล้างเข่าซ้ายด้วยน้ำ");
          expect(text.split("เข่าซ้าย")).toHaveLength(3);
          expect(text.split("คันที่เข่าซ้าย")).toHaveLength(2);
        } else expect(text.split("เข่าซ้าย")).toHaveLength(3);
      }
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(retained.asNeededFor).toEqual([reason]);
      if (graph) expect(parseInstructionGraphExtension(retained.extension)).toMatchObject({
        sourceText: "Wash the left knee with water", sourceLocale: "en", actions: [{
          predicate: { lemma: "wash" }, relation: "with", args: [
            { role: AdviceArgumentRole.Site, text: "the left knee", coding: { system: SNOMED, code: "82169009" } },
            { role: AdviceArgumentRole.Substance, text: "water", relation: "with",
              coding: { system: SNOMED, code: "11713004" }, i18n: { th: "น้ำ" } },
          ]
        }]
      });
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("does not infer visible anatomy from a selected code behind opaque provider site wording", () => {
    const site = { concept: { text: "left knee", coding: [{ system: SNOMED, code: "82169009" }],
      _text: buildTranslationPrimitiveElement({ th: "บริเวณที่แพทย์ทำเครื่องหมาย" }) } };
    const reason = reasonAt("pain", "82169009");
    const source = wire({ ...oral, site, asNeededFor: [reason] }), saved = JSON.stringify(source);
    for (const input of views(source)) {
      const text = normalized(input, "th");
      expect(text).toContain("ปวดที่เข่าซ้าย");
      expect(text).toContain("บริเวณที่แพทย์ทำเครื่องหมาย");
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(retained.site).toEqual(site);
      expect(retained.asNeededFor).toEqual([reason]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("does not claim an untranslated spatial relation through opaque translation-only site wording", () => {
    const opaque = "บริเวณที่แพทย์ทำเครื่องหมาย";
    const spatial = buildBodySiteSpatialRelationExtension({
      relationText: "along the edge of", targetText: "left knee",
      targetCoding: { system: SNOMED, code: "82169009" },
      sourceText: "along the edge of the left knee"
    })!;
    const site = { concept: { _text: buildTranslationPrimitiveElement({ th: opaque }), extension: [spatial] } };
    const reason = { text: "pain", coding: [{ system: SNOMED, code: "22253000:363698007=82169009" }],
      extension: [spatial] };
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }], site, asNeededFor: [reason] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const style of ["short", "long"] as const) {
        const text = normalized(input, "th", style);
        expect(text).toContain("ปวดที่เข่าซ้าย");
        expect(text.split(opaque)).toHaveLength(2);
      }
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(retained.site).toEqual(site);
      expect(retained.asNeededFor).toEqual([reason]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("retains complete provider reason wording and an independently authored spatial relation once", () => {
    const spatial = buildBodySiteSpatialRelationExtension({ relationText: "below", targetText: "left knee",
      targetCoding: { system: SNOMED, code: "82169009" } })!;
    for (const complete of [false, true]) {
      const reason = { text: "pain", coding: [{ system: SNOMED, code: "22253000:363698007=82169009" }],
        ...(complete ? { _text: buildTranslationPrimitiveElement({ th: "ปวดมากที่เข่าซ้าย" }) }
          : { extension: [spatial] }) };
      const source = wire({ ...oral, site: { concept: { text: "left knee" } }, asNeededFor: [reason] });
      const saved = JSON.stringify(source);
      for (const input of views(source)) {
        const text = normalized(input, "th");
        const expected = complete ? "ปวดมากที่เข่าซ้าย" : "ปวดใต้เข่าซ้าย";
        expect(text).toContain(expected);
        expect(text.split(expected)).toHaveLength(2);
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor).toEqual([reason]);
      }
      expect(JSON.stringify(source)).toBe(saved);
    }
  });
});

describe("contextual PRN spatial facts", () => {
  it.each([
    { source: "apply to below left knee before sleep and when itchy", relation: "below", target: "left knee",
      code: "418363000:363698007=82169009", english: "below the left knee as needed for itch", thai: "ใต้เข่าซ้าย" },
    { source: "apply to back of hand prn itchiness", relation: "back", target: "hand",
      code: "418363000:363698007=731077003", english: "itchiness to the back of the hand", thai: "หลังมือ" }
  ])("retains the inferred complete $relation relation through native and fresh wire views", async fixture => {
    for (const parse of [parseSig, parseSigAsync]) {
      const parsed = await parse(fixture.source);
      const prn = parsed.meta.canonical.clauses[0].prn!;
      for (const reason of [prn.reason, prn.reasons?.[0]]) {
        expect(reason?.coding?.code).toBe(fixture.code);
        expect(reason?.spatialRelation).toMatchObject({ relationText: fixture.relation, targetText: fixture.target });
      }
      const saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const english = normalized(input, "en");
        expect(english).toContain(fixture.english);
        expect(english.split(fixture.english)).toHaveLength(2);
        const thai = normalized(input, "th");
        expect(thai.split(fixture.thai)).toHaveLength(2);
        const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
        expect(retained.asNeededFor?.[0].coding?.[0].code).toBe(fixture.code);
        expect(parseBodySiteSpatialRelationExtension(retained.asNeededFor?.[0]))
          .toMatchObject({ relationText: fixture.relation, targetText: fixture.target });
      }
      expect(JSON.stringify(parsed)).toBe(saved);
      expect(parsed.input).toBe(fixture.source);
    }
  });

  it("retains an exact provider-selected AT finding independently of the contextual BELOW application", async () => {
    const source = "apply to below left knee before sleep and when itchy";
    const selected = { text: "itch", coding: { system: SNOMED, code: "418363000:363698007=82169009",
      display: "Selected itch at left knee" } };
    for (const parse of [parseSig, parseSigAsync]) {
      const parsed = await parse(source, { prnReasonMap: { itch: selected } });
      const prn = parsed.meta.canonical.clauses[0].prn!;
      for (const reason of [prn.reason, prn.reasons?.[0]]) {
        expect(reason?.coding?.code).toBe(selected.coding.code);
        expect(reason?.spatialRelation).toBeUndefined();
      }
      const saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const english = normalized(input, "en");
        expect(english).toContain("below the left knee as needed for itch at left knee");
        const thai = normalized(input, "th");
        expect(thai).toContain("ใต้เข่าซ้าย");
        expect(thai).toContain("คันที่เข่าซ้าย");
        const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
        expect(retained.asNeededFor?.[0].coding?.[0]).toMatchObject(selected.coding);
        expect(parseBodySiteSpatialRelationExtension(retained.asNeededFor?.[0])).toBeUndefined();
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  });
});


describe("spatial target dose scope and selected namespace", () => {
  const target = { system: SNOMED, code: "89644007" };
  const spatial = { relationText: "behind", targetText: "left ear", targetCoding: target };
  const countExtension = { url: "urn:ezmedicationinput:body-site-administration-target-count", valueInteger: 2 };

  for (const { unit, allocation } of [
    { unit: "pump", allocation: "per-target" },
    { unit: "g", allocation: undefined }
  ]) {
    it.each([
      { relation: "behind", site: "left ear", en: "behind the left ear", th: "ด้านหลังหูซ้าย" },
      { relation: "back", site: "left ear", en: "back of the left ear", th: "ด้านหลังหูซ้าย" },
      { relation: "behind", site: "head", en: "behind the left ear", th: "ด้านหลังหูซ้าย" }
    ])("keeps " + unit + " dose scope across two spatial sites ($relation, $site)", fixture => {
      const relation = { ...spatial, relationText: fixture.relation };
      const concept = { text: fixture.site,
        extension: [countExtension, buildBodySiteSpatialRelationExtension(relation)!] };
      const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit } }],
        ...(allocation ? { modifierExtension: [{
          url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: allocation
        }] } : {}),
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }, site: { concept } });
      const saved = JSON.stringify(source);
      for (const input of views(source)) {
        for (const style of ["short", "long"] as const) {
          const en = normalized(input, "en", style), th = normalized(input, "th", style);
          expect(en).toContain(fixture.en);
          expect(en.split("across 2 sites")).toHaveLength(2);
          expect(en.includes("per administration target")).toBe(unit === "pump");
          expect(th).toContain(fixture.th);
          expect(th.split("รวม 2 จุด")).toHaveLength(2);
          expect(th.includes("แต่ละจุด")).toBe(unit === "pump");
        }
        const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
        expect(retained.site).toEqual({ concept });
        expect(retained.doseAndRate?.[0].doseQuantity).toEqual({ value: 1, unit });
        expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
          from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits)
          .toBe(unit === "pump" ? 4 : 2);
      }
      expect(JSON.stringify(source)).toBe(saved);
    });
  }

  it.each([
    { name: "both eyes", targetText: "both eyes", coding: { system: SNOMED, code: "40638003" },
      primary: undefined, unit: "drop", allocation: "per-target", count: 2, en: "both eyes", th: "ตาทั้งสองข้าง", scope: true, showCount: false },
    { name: "coding-only both eyes", targetText: undefined, coding: { system: SNOMED, code: "40638003" },
      primary: undefined, unit: "drop", allocation: "per-target", count: 2, en: "both eyes", th: "ตาทั้งสองข้าง", scope: true, showCount: false },
    { name: "both knees", targetText: "both knees", coding: undefined,
      primary: undefined, unit: "pump", allocation: "per-target", count: 2, en: "both knees", th: "เข่าทั้งสองข้าง", scope: true, showCount: false },
    { name: "paired heels per target", targetText: "both heels", coding: undefined,
      primary: undefined, unit: "pump", allocation: "per-target", count: 2, en: "both heels", th: "ส้นเท้าทั้งสองข้าง", scope: true, showCount: false },
    { name: "paired heels aggregate amount", targetText: "both heels", coding: undefined,
      primary: undefined, unit: "g", count: 2, en: "both heels", th: "ส้นเท้าทั้งสองข้าง", scope: false, showCount: false },
    { name: "explicit count mismatch", targetText: "both eyes", coding: { system: SNOMED, code: "40638003" },
      primary: undefined, unit: "drop", allocation: "per-target", count: 3, en: "both eyes", th: "ตาทั้งสองข้าง", scope: true, showCount: true },
    { name: "independent broader site", targetText: "both eyes", coding: { system: SNOMED, code: "40638003" },
      primary: "head", unit: "drop", allocation: "per-target", count: 2, en: "both eyes", th: "ตาทั้งสองข้าง", scope: true, showCount: true },
    { name: "independent opaque site", targetText: "both eyes", coding: { system: SNOMED, code: "40638003" },
      primary: "clinician-marked area", unit: "drop", allocation: "per-target", count: 2, en: "both eyes", th: "ตาทั้งสองข้าง", scope: true, showCount: true },
    { name: "opaque target with selected coding", targetText: "clinician-marked area", coding: { system: SNOMED, code: "40638003" },
      primary: undefined, unit: "drop", allocation: "per-target", count: 2, en: "the clinician-marked area", th: "clinician-marked area", scope: true, showCount: true },
    { name: "opaque target with unknown namespace", targetText: "clinician-marked area",
      coding: { code: "40638003", _system: { extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
      }] } },
      primary: undefined, unit: "drop", allocation: "per-target", count: 2, en: "the clinician-marked area", th: "clinician-marked area", scope: true, showCount: true }
  ])("uses the spatial-only target multiplicity without replacing primary meaning: $name", fixture => {
    const relation = { relationText: "around", targetText: fixture.targetText, targetCoding: fixture.coding };
    const concept = { ...(fixture.primary ? { text: fixture.primary } : {}), extension: [
      { ...countExtension, valueInteger: fixture.count }, buildBodySiteSpatialRelationExtension(relation)!
    ] };
    const quantity = { value: 1, unit: fixture.unit };
    const source = wire({ doseAndRate: [{ doseQuantity: quantity }],
      ...(fixture.allocation ? { modifierExtension: [{
        url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: fixture.allocation
      }] } : {}),
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }, site: { concept } });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const en = normalized(input, "en", style), th = normalized(input, "th", style);
        expect(en).toContain("around " + fixture.en);
        expect(th).toContain("รอบ" + fixture.th);
        expect(en.includes("per administration target")).toBe(fixture.scope);
        expect(th.includes("แต่ละจุด")).toBe(fixture.scope);
        expect(en.includes("across " + fixture.count + " sites")).toBe(fixture.showCount);
        expect(th.includes("รวม " + fixture.count + " จุด")).toBe(fixture.showCount);
        if (fixture.primary) expect(en).toContain(fixture.primary);
        if (fixture.targetText === "clinician-marked area") {
          expect(en).not.toContain("both eyes");
          expect(th).not.toContain("ตาทั้งสองข้าง");
        }
      }
      const retained = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0];
      expect(retained.site).toEqual({ concept });
      expect(retained.doseAndRate?.[0].doseQuantity).toEqual(quantity);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  const unknown = { code: target.code, _system: { extension: [{
    url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
  }] } };
  it("requires a known matching namespace for typed spatial equality", () => {
    expect(sameBodySiteSpatialRelation(spatial, { ...spatial, targetCoding: { code: target.code } })).toBe(true);
    expect(sameBodySiteSpatialRelation(spatial, { ...spatial, targetCoding: unknown })).toBe(false);
    expect(sameBodySiteSpatialRelation({ ...spatial, targetCoding: unknown }, { ...spatial, targetCoding: unknown })).toBe(false);
    expect(sameBodySiteSpatialRelation(spatial, { ...spatial, targetCoding: { ...target, version: "new" } })).toBe(false);
    const local = { ...spatial, targetCoding: { system: "urn:clinic:site", code: target.code } };
    expect(sameBodySiteSpatialRelation(local, { ...local })).toBe(true);
    expect(sameBodySiteSpatialRelation(local, spatial)).toBe(false);
    const relation = { ...spatial, relationCoding: { system: SNOMED, code: "255551008" } };
    expect(sameBodySiteSpatialRelation(relation, { ...relation,
      relationCoding: { ...unknown, code: "255551008" } })).toBe(false);
  });

  it.each([
    { name: "legacy SNOMED", coding: { code: target.code }, shared: true },
    { name: "explicit SNOMED", coding: target, shared: true },
    { name: "explicit unknown", coding: unknown, shared: false },
    { name: "independent namespace", coding: { system: "urn:clinic:site", code: target.code }, shared: false }
  ])("retains an independent PRN relation for $name", fixture => {
    const reason = { text: "pain", coding: [{ system: SNOMED, code: "22253000" }],
      extension: [buildBodySiteSpatialRelationExtension({ ...spatial, targetCoding: fixture.coding })!] };
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { concept: { text: "left ear", coding: [target], extension: [buildBodySiteSpatialRelationExtension(spatial)!] } },
      asNeededFor: [reason] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      for (const locale of ["en", "th"]) {
        const location = locale === "en" ? "behind the left ear" : "ด้านหลังหูซ้าย";
        expect(normalized(input, locale).split(location)).toHaveLength(fixture.shared ? 2 : 3);
        expect(normalized(input, locale, "short").split(location)).toHaveLength(3);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor).toEqual([reason]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });
});

describe("PRN wording retains independently selected spatial specificity", () => {
  for (const code of ["22253000", "22253000:363698007=81745001"]) {
    it.each([
      { text: "pain near eye", complete: false },
      { text: "pain near left eye", complete: true },
      { text: "severe pain near eye", complete: false }
    ])("retains selected left-eye relation beside " + code + " $text", fixture => {
      const spatial = { relationText: "near", targetText: "eye",
        targetCoding: { system: SNOMED, code: "1290031003" } };
      const reason = { text: fixture.text, coding: [{ system: SNOMED, code }],
        extension: [buildBodySiteSpatialRelationExtension(spatial)!] };
      const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }], asNeededFor: [reason] });
      const saved = JSON.stringify(source);
      for (const input of views(source)) {
        for (const style of ["short", "long"] as const) {
          const en = normalized(input, "en", style), th = normalized(input, "th", style);
          expect(en).toContain("left eye");
          expect(th).toContain("ตาซ้าย");
          if (fixture.complete) {
            expect(en.split("near")).toHaveLength(2);
            expect(th.split("ใกล้")).toHaveLength(2);
          } else {
            expect(en).toContain(fixture.text);
            expect(en).toContain("near the left eye");
            if (fixture.text.startsWith("severe")) expect(th).toContain("severe");
          }
        }
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor).toEqual([reason]);
      }
      expect(JSON.stringify(source)).toBe(saved);
    });
  }
});


describe("selected PRN indication extent and administration sites", () => {
  const phrase = "pain to the left knee";
  const selected = { text: phrase, coding: { system: SNOMED, code: "22253000:363698007=82169009" },
    i18n: { th: "ปวดที่เข่าซ้าย" } };
  const choices: Array<{ name: string; options(source: string): ParseOptions }> = [
    { name: "PRN vocabulary", options: () => ({ prnReasonMap: { [phrase]: selected } }) },
    { name: "shared symptom vocabulary", options: () => ({ symptomMap: { [phrase]: selected } }) },
    { name: "registered full alias", options: () => ({ prnReasonMap: {
      "selected knee pain": { ...selected, text: "selected knee pain", aliases: [phrase] }
    } }) },
    { name: "selected text", options: () => ({ prnReasonSelections: { text: phrase, resolution: selected } }) },
    { name: "selected canonical", options: () => ({ prnReasonSelections: { canonical: phrase, resolution: selected } }) },
    { name: "selected source range", options: source => ({ prnReasonSelections: {
      range: { start: source.indexOf(phrase), end: source.indexOf(phrase) + phrase.length }, resolution: selected
    } }) },
    { name: "selected head within a complete source range", options: source => ({ prnReasonSelections: {
      canonical: "pain", range: { start: source.indexOf(phrase), end: source.indexOf(phrase) + phrase.length },
      resolution: selected
    } }) },
    { name: "selected combined canonical", options: () => ({ prnReasonSelections: {
      canonical: "left knee pain", resolution: selected
    } }) },
    { name: "selected combined text", options: () => ({ prnReasonSelections: {
      text: "left knee pain", resolution: selected
    } }) }
  ];
  it.each(choices)("retains a complete indication selected by $name", fixture => {
    const source = "Apply 1 patch as needed for " + phrase + " daily";
    const options = fixture.options(source), savedOptions = JSON.stringify(options);
    const state = parseClauseState(source, options);
    expect(state.prnReasonLookupRequest).toMatchObject({ text: phrase, sourceText: phrase,
      range: { start: source.indexOf(phrase), end: source.indexOf(phrase) + phrase.length } });
    const parsed = parseSig(source, options), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.site).toBeUndefined();
      expect(row.asNeededFor?.[0]).toMatchObject({ text: phrase, coding: [selected.coding] });
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "patch" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(normalized(input, "en")).toContain(phrase);
      expect(normalized(input, "th")).toContain("ปวดที่เข่าซ้าย");
    }
    expect(parsed.input).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
    expect(JSON.stringify(options)).toBe(savedOptions);
  });

  it.each([choices[0], choices[5]])("keeps a separate authored administration site beside $name", fixture => {
    const source = "Apply 1 patch to the right arm as needed for " + phrase;
    const options = fixture.options(source), saved = JSON.stringify(options), parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.site).toMatchObject({ text: "right arm", coding: [{ system: SNOMED, code: "53120007:272741003=24028007" }] });
      expect(row.asNeededFor?.[0]).toMatchObject({ text: phrase, coding: [selected.coding] });
      const en = normalized(input, "en");
      expect(en).toContain("right arm"); expect(en).toContain(phrase);
    }
    expect(JSON.stringify(options)).toBe(saved);
  });

  it.each([
    { name: "stock ambiguity", options: {} },
    { name: "head-only vocabulary", options: { prnReasonMap: { pain: { text: "pain", coding: { system: SNOMED, code: "22253000" } } } } },
    { name: "head-only selection", options: { prnReasonSelections: { canonical: "pain", resolution: {
      text: "pain", coding: { system: SNOMED, code: "22253000" } } } } },
    { name: "head-only selected text", options: { prnReasonSelections: { text: "pain", resolution: {
      text: "pain", coding: { system: SNOMED, code: "22253000" } } } } },
    { name: "nonmatching selected range", options: { prnReasonSelections: { text: phrase,
      range: { start: 0, end: phrase.length }, resolution: selected } } }
  ] satisfies Array<{ name: string; options: ParseOptions }>)("retains the administration reading with $name", fixture => {
    const source = "Apply 1 patch as needed for " + phrase, parsed = parseSig(source, fixture.options);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.site).toMatchObject({ text: "left knee", coding: [{ code: "82169009" }] });
      expect(row.asNeededFor?.[0]).toMatchObject({ text: "pain", coding: [{ code: "22253000" }] });
      expect(normalized(input, "en")).toContain("as needed for pain to the left knee");
    }
    expect(parsed.input).toBe(source);
  });

  it.each([
    { source: "Apply 1 patch to the left knee as needed for pain", site: "82169009", reason: "pain" },
    { source: "Apply 1 patch when painful to the left knee", site: "82169009", reason: "pain" },
    { source: "Instill 1 drop as needed for itch to the left eye", site: "1290031003", reason: "itch" }
  ])("preserves the ordinary administration target in $source", fixture => {
    const parsed = parseSig(fixture.source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.site?.coding?.[0].code).toBe(fixture.site);
      expect(row.asNeededFor?.[0].text).toBe(fixture.reason);
      expect(row.doseAndRate?.[0].doseQuantity?.value).toBe(1);
    }
  });

  it("retains the already-supported unambiguous indication location without configured vocabulary", () => {
    const text = "pain in the left knee", parsed = parseSig("Apply 1 patch as needed for " + text);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.site).toBeUndefined();
      expect(row.asNeededFor?.[0]).toMatchObject({ text, coding: [selected.coding] });
      expect(normalized(input, "en")).toContain(text);
    }
  });
});

describe("selected procedural ownership before fallback", () => {
  it.each([
    { source: "Take 1 tablet daily. If dizzy, do not crush and do not chew.",
      actions: ["crush", "chew"], en: ["do not crush", "do not chew"],
      th: ["ห้ามบด", "ห้ามเคี้ยว"], condition: "dizzy", conditionCode: "404640003",
      sharedEnglish: "take 1 tablet orally once daily. if dizzy, do not crush and do not chew.",
      sharedThai: "รับประทานครั้งละ 1 เม็ด วันละครั้ง. ถ้าเวียนศีรษะห้ามบด และห้ามเคี้ยว." },
    { source: "Take 1 tablet daily. If irritated, wash hands and cover wound.",
      actions: ["wash", "cover"], en: ["wash hands", "cover the wound"],
      th: ["ล้างมือ", "ปิดคลุมแผล"], condition: "irritated", conditionCode: "257553007",
      sharedEnglish: "take 1 tablet orally once daily. if irritated, wash hands and cover the wound.",
      sharedThai: "รับประทานครั้งละ 1 เม็ด วันละครั้ง. ถ้าระคายเคืองให้ล้างมือ และ ปิดคลุมแผล." },
    { source: "Take 1 tablet daily. If dizzy, do not crush, and do not chew.",
      actions: ["crush", "chew"], en: ["do not crush", "do not chew"],
      th: ["ห้ามบด", "ห้ามเคี้ยว"], condition: "dizzy", conditionCode: "404640003",
      sharedEnglish: "take 1 tablet orally once daily. if dizzy, do not crush and do not chew.",
      sharedThai: "รับประทานครั้งละ 1 เม็ด วันละครั้ง. ถ้าเวียนศีรษะห้ามบด และห้ามเคี้ยว." }
  ])("retains each selected conditional daughter once: $source", fixture => {
    const parsed = parseSig(fixture.source), clause = parsed.meta.canonical.clauses[0];
    expect(clause.prn).toBeUndefined();
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      const component = projected.fhirNext.step[0].component[0];
      const graph = parseInstructionGraphExtension(component.extension)!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(fixture.actions);
      expect(graph.relations?.filter(relation => relation.kind === "if" &&
        relation.fromActionIndex === undefined).map(relation =>
          graph.actions[relation.toActionIndex].predicate.lemma)).toEqual(fixture.actions);
      // One selected antecedent owns both authored conjuncts. Keep that
      // predicate/source proof even when its wording is emitted only once.
      const guards = graph.relations!.filter(relation => relation.kind === "if" &&
        relation.fromActionIndex === undefined);
      const sourceStart = fixture.source.indexOf("If ");
      const sourceEnd = fixture.source.indexOf(",", sourceStart) + 1;
      const predicateStart = fixture.source.indexOf(fixture.condition, sourceStart);
      expect(graph.sourceText).toBe(fixture.source);
      for (const guard of guards) {
        expect(guard.span).toEqual({ start: sourceStart, end: sourceEnd });
        expect(guard.text).toBe(fixture.source.slice(sourceStart, sourceEnd));
        expect(guard.condition).toMatchObject({
          role: "condition", text: fixture.condition,
          coding: { system: "http://snomed.info/sct", code: fixture.conditionCode },
          span: { start: predicateStart, end: predicateStart + fixture.condition.length }
        });
      }
      expect(guards[0].condition).toEqual(guards[1].condition);
      const connector = graph.connectorSpans?.find(value => value.coordination === "conjunction" &&
        graph.actions[0].span.end <= value.start && value.end <= graph.actions[1].span.start);
      expect(connector).toBeDefined();
      expect(fixture.source.slice(connector!.start, connector!.end)).toBe(connector!.text);
      expect(graph.relations!.some(relation => relation.kind === "then")).toBe(false);
      expect(component.asNeeded).not.toBe(true);
      expect(component.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      for (const locale of ["en", "th"] as const) {
        const text = normalized(input, locale).toLowerCase();
        for (const action of fixture[locale]) expect(text.split(action)).toHaveLength(2);
        if (locale === "en") expect(text).toBe(fixture.sharedEnglish);
        else {
          expect(text).toBe(fixture.sharedThai);
          expect(text).not.toContain("and do not");
          expect(text).not.toContain("hands and cover");
        }
      }
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "Wash hands and take 1 tablet daily.", frequency: 1, unit: "tab",
      site: undefined, code: undefined, en: "take 1 tablet orally once daily", th: "รับประทาน" },
    { source: "Wash hands and instill 1 drop OD BID.", frequency: 2, unit: "drop",
      site: "right eye", code: "1290032005", en: "instill 1 drop twice daily in the right eye", th: "ตาขวา" },
    { source: "Wash hands and instill 1 drop in the right eye daily.", frequency: 1, unit: "drop",
      site: "right eye", code: "1290032005", en: "instill 1 drop once daily in the right eye", th: "ตาขวา" }
  ])("keeps the preparatory argument out of the medication site: $source", fixture => {
    const parsed = parseSig(fixture.source), clause = parsed.meta.canonical.clauses[0];
    expect(clause.site?.text).toBe(fixture.site);
    expect(clause.site?.coding?.code).toBe(fixture.code);
    expect(clause.schedule).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      const component = projected.fhirNext.step[0].component[0];
      const graph = parseInstructionGraphExtension(component.extension)!;
      expect(graph.actions.filter(action => action.predicate.lemma === "wash")).toHaveLength(1);
      expect(graph.actions.find(action => action.predicate.lemma === "wash")?.args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site, text: "hands" }));
      const en = normalized(input, "en").toLowerCase(), th = normalized(input, "th");
      expect(en).toContain(fixture.en);
      expect(en.split("hands")).toHaveLength(2);
      expect(en).not.toContain("to the hands");
      expect(th.split("มือ")).toHaveLength(2);
      expect(th).toContain(fixture.th);
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 2 * fixture.frequency, unit: fixture.unit, quantityKind: "scheduled" });
      expect(projected.fhir[0].site?.text).toBe(fixture.site);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains a standalone primary cleansing site and the existing qualitative shared site", () => {
    const standalone = parseSig("Wash hands daily.").meta.canonical.clauses[0];
    expect(standalone.site).toMatchObject({ text: "hands", coding: { code: "85562004" } });
    expect(standalone.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    const shared = parseSig("wash affected area then apply thin layer bid");
    expect(shared.longText).toBe("Wash the affected area; then apply a thin layer twice daily to the affected area.");
  });
});

describe("S36 complete spatial wording count scope", () => {
  const fixtures = [
    { target: "both eyes", relation: "around", unit: "drop", allocation: "per-target", code: "40638003",
      thai: "รอบตาทั้งสองข้าง", count: 2, perTarget: true },
    { target: "both knees", relation: "around", unit: "pump", allocation: "per-target", code: undefined,
      thai: "รอบเข่าทั้งสองข้าง", count: 2, perTarget: true },
    { target: "both heels", relation: "around", unit: "pump", allocation: "per-target", code: undefined,
      thai: "รอบส้นเท้าทั้งสองข้าง", count: 2, perTarget: true },
    { target: "both heels", relation: "around", unit: "g", code: undefined,
      thai: "รอบส้นเท้าทั้งสองข้าง", count: 2, perTarget: false },
    { target: "both knees", relation: "behind", unit: "pump", allocation: "per-target", code: undefined,
      thai: "ด้านหลังเข่าทั้งสองข้าง", count: 2, perTarget: true },
    { target: "both eyes", relation: "around", unit: "drop", allocation: "per-target", code: "40638003",
      thai: "รอบตาทั้งสองข้าง", count: 3, perTarget: true }
  ];
  it.each(fixtures)("uses the actual spatial target for $relation $target, $unit, count $count", fixture => {
    const text = fixture.relation + " " + fixture.target;
    const relation = { relationText: fixture.relation, targetText: fixture.target,
      ...(fixture.code ? { targetCoding: { system: SNOMED, code: fixture.code } } : {}) };
    const concept = { text, extension: [
      { url: "urn:ezmedicationinput:body-site-administration-target-count", valueInteger: fixture.count },
      buildBodySiteSpatialRelationExtension(relation)!
    ] };
    const doseAndRate = [{ doseQuantity: { value: 1, unit: fixture.unit } }];
    const route = { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] };
    const timing = { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } };
    const allocation = fixture.allocation ? { modifierExtension: [{
      url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: fixture.allocation
    }] } : {};
    const r5 = { doseAndRate, route, timing, site: concept, ...allocation };
    const r6 = wire({ doseAndRate, route, timing, site: { concept }, ...allocation });
    for (const input of [r5, r6, importCanonicalCourse(r5), importCanonicalCourse(r6)]) {
      for (const style of ["short", "long"] as const) {
        const en = normalized(input, "en", style), th = normalized(input, "th", style);
        expect(en).toContain(text);
        expect(th).toContain(fixture.thai);
        expect(en.includes("per administration target")).toBe(fixture.perTarget);
        expect(th.includes("แต่ละจุด")).toBe(fixture.perTarget);
        expect(en.includes("across " + fixture.count + " sites")).toBe(fixture.count !== 2);
        expect(th.includes("รวม " + fixture.count + " จุด")).toBe(fixture.count !== 2);
      }
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir[0].site).toEqual(concept);
      expect(projected.fhirNext.step[0].component[0].site).toEqual({ concept });
    }
  });
  it.each(fixtures.slice(0, 4))("preserves parsed spatial source wording: $target, $unit", fixture => {
    const source = "Apply 1 " + fixture.unit + " " + fixture.relation + " " + fixture.target + " daily";
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].site?.spatialRelation)
      .toMatchObject({ relationText: fixture.relation, targetText: fixture.target });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const style of ["short", "long"] as const) {
        expect(normalized(input, "en", style)).toContain(fixture.relation + " " + fixture.target);
        const th = normalized(input, "th", style);
        expect(th).toContain(fixture.thai);
        expect(th).not.toContain("รวม 2 จุด");
      }
    }
  });
});


describe("S41 complete Thai laterality wording", () => {
  const fixtures = [
    ["both shoulders", "ไหล่ทั้งสองข้าง"],
    ["both cheeks", "แก้มทั้งสองข้าง"],
    ["both thighs", "ต้นขาทั้งสองข้าง"],
    ["both buttocks", "สะโพกทั้งสองข้าง"],
    ["both arms", "แขนทั้งสองข้าง"],
    ["both knees", "เข่าทั้งสองข้าง"],
    ["left shoulder", "ไหล่ซ้าย"],
    ["right thigh", "ต้นขาขวา"]
  ];
  const doseAndRate = [{ doseQuantity: { value: 1, unit: "pump" } }];
  const route = { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] };
  const timing = { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } };
  it.each(fixtures)("renders one complete selected site: %s", (site, thai) => {
    const parsed = parseSig("Apply 1 pump to " + site + " daily");
    const r5 = { doseAndRate, route, timing, site: { text: site } };
    const r6 = wire({ doseAndRate, route, timing, site: { concept: { text: site } } });
    for (const [input, perTarget] of [
      [parsed.meta.canonical.course!, true], [fresh(parsed.fhir), true], [fresh(parsed.fhirNext), true],
      [r5, false], [r6, false], [importCanonicalCourse(r5), false], [importCanonicalCourse(r6), false]
    ] as const) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const en = normalized(input, "en", style), th = normalized(input, "th", style);
        const registeredPerTarget = site === "both knees" && perTarget;
        expect(en).toContain(registeredPerTarget ? "each of the knees" : site);
        expect(th).toContain(registeredPerTarget ? "เข่าข้างละ" : thai);
        expect(th.split("ทั้งสองข้าง")).toHaveLength(!registeredPerTarget && site.startsWith("both ") ? 2 : 1);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["ไหล่ทั้งสองข้าง", "บริเวณที่แพทย์ทำเครื่องหมาย"])(
    "retains complete provider wording without adding a side: %s", thai => {
      const concept = { text: "both shoulders", _text: buildTranslationPrimitiveElement({ th: thai }) };
      const r5 = { doseAndRate, route, timing, site: concept };
      const r6 = wire({ doseAndRate, route, timing, site: { concept } });
      for (const input of [r5, r6, importCanonicalCourse(r5), importCanonicalCourse(r6)]) {
        for (const style of ["short", "long"] as const) {
          expect(normalized(input, "en", style)).toContain("both shoulders");
          const th = normalized(input, "th", style);
          expect(th).toContain(thai);
          expect(th.split("ทั้งสองข้าง")).toHaveLength(thai === "ไหล่ทั้งสองข้าง" ? 2 : 1);
        }
        const projected = projectCanonicalCourse(importCanonicalCourse(input));
        expect(projected.fhir[0].site).toEqual(concept);
        expect(projected.fhirNext.step[0].component[0].site).toEqual({ concept });
      }
    });
  it("keeps complete registered anatomy wording when a procedural site adds focus", () => {
    const parsed = parseSig("Clean both shoulders only", {
      siteCodeMap: { shoulders: { text: "shoulders", i18n: { th: "ไหล่ทั้งสองข้าง" } } }
    });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input, "en")).toContain("both shoulders only");
      const th = normalized(input, "th");
      expect(th).toContain("ทำความสะอาดไหล่ทั้งสองข้างเท่านั้น");
      expect(th).not.toContain("ทั้งสองข้างทั้งสองข้าง");
    }
  });
});


describe("typed dose-led procedural ownership", () => {
  it.each([
    { source: "1 tablet daily. If irritated, wash hands.", unit: "tab", frequency: 1,
      route: undefined, site: undefined, condition: true },
    { source: "1 tablet daily. Wash hands if irritated.", unit: "tab", frequency: 1,
      route: undefined, site: undefined, condition: true },
    { source: "Take 1 tablet daily. Wash hands if irritated.", unit: "tab", frequency: 1,
      route: RouteCode["Oral route"], site: undefined, condition: true },
    { source: "Apply 1 g to the left knee twice daily. Wash hands if irritated.", unit: "g", frequency: 2,
      route: RouteCode["Topical route"], site: "82169009", condition: true },
    { source: "1 drop OD BID. If irritated, wash hands.", unit: "drop", frequency: 2,
      route: RouteCode["Ophthalmic route"], site: "1290032005", condition: true },
    { source: "Wash hands, then 1 drop OD BID.", unit: "drop", frequency: 2,
      route: RouteCode["Ophthalmic route"], site: "1290032005", condition: false },
    { source: "Wash hands and 1 drop OD BID.", unit: "drop", frequency: 2,
      route: RouteCode["Ophthalmic route"], site: "1290032005", condition: false },
    { source: "Wash hands, then 1 tablet daily.", unit: "tab", frequency: 1,
      route: undefined, site: undefined, condition: false },
    { source: "ล้างมือแล้ว 1 เม็ด วันละ 1 ครั้ง", unit: "tab", frequency: 1,
      route: undefined, site: undefined, condition: false }
  ])("keeps the administration and procedure independently owned: $source", fixture => {
    const parsed = parseSig(fixture.source), clause = parsed.meta.canonical.clauses[0];
    const parsedBefore = JSON.stringify(parsed);
    expect(clause.dose).toMatchObject({ value: 1, unit: fixture.unit });
    expect(clause.route?.code).toBe(fixture.route);
    expect(clause.site?.coding?.code).toBe(fixture.site);
    expect(clause.prn?.enabled).not.toBe(true);
    const execution = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      const row = projected.fhir[0], component = projected.fhirNext.step[0].component[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: fixture.unit });
      if (fixture.route) expect(row.route?.coding)
        .toContainEqual(expect.objectContaining({ system: SNOMED, code: fixture.route }));
      else expect(row.route).toBeUndefined();
      expect(row.site?.coding?.[0]?.code).toBe(fixture.site);
      expect(component.asNeeded).not.toBe(true);
      expect(component.timing?.repeat).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      const graph = parseInstructionGraphExtension(component.extension)!;
      expect(graph).toBeDefined();
      const washes = graph.actions.filter(action => action.predicate.lemma === "wash");
      expect(washes).toHaveLength(1);
      expect(washes[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Site, coding: expect.objectContaining({ system: SNOMED, code: "85562004" })
      }));
      const conditions = graph.relations?.filter(relation => relation.kind === "if" &&
        graph.actions[relation.toActionIndex].predicate.lemma === "wash") ?? [];
      expect(conditions).toHaveLength(fixture.condition ? 1 : 0);
      const en = normalized(input, "en").toLowerCase(), th = normalized(input, "th");
      expect(en.match(/wash (?:the )?hands?\b/gu)).toHaveLength(1);
      expect(th.split("ล้างมือ")).toHaveLength(2);
      expect(en).not.toContain("to the hands");
      expect(th).not.toContain("บริเวณมือ");
      expect(en).toContain(fixture.frequency === 2 ? "twice daily" : "once daily");
      if (!fixture.condition) {
        expect(en.indexOf("wash")).toBeLessThan(en.indexOf(fixture.unit === "drop" ? "instill" : "use 1"));
        expect(th.indexOf("ล้างมือ")).toBeLessThan(th.indexOf(fixture.unit === "drop" ? "หยอด" : "ใช้ครั้งละ"));
      }
      if (fixture.condition) {
        expect(en.split("if irritated")).toHaveLength(2);
        expect(th.split("ระคายเคือง")).toHaveLength(2);
      }
      if (fixture.site === "1290032005") {
        expect(en).toContain("right eye");
        expect(th).toContain("ตาขวา");
      }
      expect(nextDueDoses(input, { ...execution, limit: fixture.frequency * 2 + 1 })
        .filter(time => Date.parse(time) < Date.parse("2026-01-07T00:00:00Z"))).toHaveLength(fixture.frequency * 2);
      expect(calculateTotalUnits({ dosage: input, ...execution, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.frequency * 2, unit: fixture.unit, quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });


  it.each([
    { source: "Wash hands and 1 to 2 drops OD BID.", unit: "drop", low: 1, high: 2,
      frequency: 2, procedure: "wash", site: "85562004" },
    { source: "Rinse the skin, then half a tablet daily.", unit: "tab", low: 0.5, high: 0.5,
      frequency: 1, procedure: "rinse", site: "181469002" }
  ])("reuses the existing complete quantity constituent: $source", fixture => {
    const parsed = parseSig(fixture.source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      const row = projected.fhir[0], component = projected.fhirNext.step[0].component[0];
      if (fixture.low !== fixture.high) {
        expect(row.doseAndRate?.[0].doseRange).toMatchObject({
          low: { value: fixture.low, unit: fixture.unit }, high: { value: fixture.high, unit: fixture.unit }
        });
      } else expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: fixture.low, unit: fixture.unit });
      const graph = parseInstructionGraphExtension(component.extension)!;
      const procedure = graph.actions.find(action => action.predicate.lemma === fixture.procedure)!;
      expect(procedure.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Site, coding: expect.objectContaining({ code: fixture.site, system: SNOMED })
      }));
      expect(graph.primaryAdministrationSpan!.start).toBeGreaterThanOrEqual(procedure.span.end);
      const execution = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(input, { ...execution, limit: fixture.frequency * 2 + 1 })
        .filter(time => Date.parse(time) < Date.parse("2026-01-07T00:00:00Z"))).toHaveLength(fixture.frequency * 2);
      expect(calculateTotalUnits({ dosage: input, ...execution, durationValue: 2, durationUnit: "d" }).totalUnits)
        .toBe(fixture.high * fixture.frequency * 2);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("selected Thai nominal modifier ownership", () => {
  it.each([
    ["thigh", "แต่ละต้นขา"], ["arm", "แต่ละแขน"],
    ["shoulder", "แต่ละไหล่"], ["cheek", "แต่ละแก้ม"],
    ["knee", "เข่าข้างละ"], ["buttock", "แต่ละสะโพก"]
  ])("retains the per-site nominal for each %s in native and fresh wire input", (site, thai) => {
    const parsed = parseSig("Apply 1 pump to each " + site + " daily");
    // The registered paired Site carries the anatomy; allocation carries
    // “each”. A compositional unpaired nominal keeps its own modifier.
    const paired = site === "knee";
    const english = paired ? "each of the knees" : "each " + site;
    const target = paired ? "both knees" : "each " + site;
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const original = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        expect(normalized(input, "en", style)).toContain(english);
        const th = normalized(input, "th", style);
        expect(th).toContain(thai);
        expect(th.split(paired ? "ข้างละ" : "แต่ละ")).toHaveLength(2);
      }
      const course = importCanonicalCourse(input);
      if (paired) expect(course.stages[0].administrations[0]).toMatchObject({
        target: { coding: [{ code: "36701003" }] }, targetCount: 2, doseAllocation: "per-target",
      });
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].site?.text).toBe(target);
      expect(projected.fhir[0].doseAndRate![0].doseQuantity).toMatchObject({ value: 1 });
      expect(JSON.stringify(input)).toBe(original);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    { site: "each thigh", code: "68367000", stock: "ต้นขา", wording: "ต้นขา", expected: "แต่ละต้นขา" },
    { site: "each arm", code: "40983000", stock: "แขน", wording: "แขน", expected: "แต่ละแขน" },
    { site: "each thigh", code: "68367000", stock: "ต้นขา", wording: "แต่ละต้นขา", expected: "แต่ละต้นขา" },
    { site: "each arm", code: "40983000", stock: "แขน", wording: "บริเวณที่แพทย์ระบุ", expected: "บริเวณที่แพทย์ระบุ" }
  ])("composes only the stock unqualified translation: $site / $wording", fixture => {
    const concept = { text: fixture.site,
      coding: [{ system: SNOMED, code: fixture.code,
        _display: buildTranslationPrimitiveElement({ th: fixture.stock }) }],
      _text: buildTranslationPrimitiveElement({ th: fixture.wording })
    };
    const doseAndRate = [{ doseQuantity: { value: 1, unit: "pump" } }];
    const route = { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] };
    const timing = { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } };
    const r5 = { doseAndRate, route, timing, site: concept };
    const r6 = wire({ doseAndRate, route, timing, site: { concept } });
    for (const input of [r5, r6, importCanonicalCourse(r5), importCanonicalCourse(r6)]) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        expect(normalized(input, "en", style)).toContain(fixture.site);
        const th = normalized(input, "th", style);
        expect(th).toContain(fixture.expected);
        expect(th.split("แต่ละ")).toHaveLength(fixture.expected.startsWith("แต่ละ") ? 2 : 1);
      }
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir[0].site).toEqual(concept);
      expect(projected.fhirNext.step[0].component[0].site).toEqual({ concept });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("dose-led events beside complete procedural sites", () => {
  const eye = { unit: "drop", value: 1, frequency: 2, route: RouteCode["Ophthalmic route"], site: "1290032005" };
  const pump = { unit: "pump", value: 1, frequency: 1, route: undefined, site: "53120007:272741003=7771000" };
  const hand = { procedure: "wash", procedureSite: "85562004", english: /wash (?:the )?hands?\b/giu, thai: "ล้างมือ" };
  const skin = { procedure: "clean", procedureSite: "181469002", english: /clean (?:the )?skin\b/giu, thai: "ทำความสะอาดผิวหนัง" };
  it.each([
    { source: "1 drop OD BID, then wash hands", ...eye, ...hand, before: false },
    { source: "1 drop OD BID and wash hands", ...eye, ...hand, before: false },
    { source: "1 หยด ตาขวา วันละ 2 ครั้ง แล้วล้างมือ", ...eye, ...hand, before: false },
    { source: "1 pump to left arm daily, then wash hands", ...pump, ...hand, before: false },
    { source: "Clean the skin and 1 pump to left arm daily", ...pump, ...skin, before: true },
    { source: "Wash hands, 1 drop OD BID", ...eye, ...hand, before: true },
    { source: "Wash hands before 1 drop OD BID", ...eye, ...hand, before: true, eventRelation: AdviceRelation.Before, eventText: "before" },
    { source: "ล้างมือก่อน 1 หยด ตาขวา วันละ 2 ครั้ง", ...eye, ...hand, before: true, eventRelation: AdviceRelation.Before, eventText: "ก่อน" },
    { source: "Wash hands after 1 drop OD BID", ...eye, ...hand, before: false, eventRelation: AdviceRelation.After, eventText: "after" },
    { source: "Clean the skin, half a tablet daily", unit: "tab", value: 0.5, frequency: 1,
      route: undefined, site: undefined, ...skin, before: true },
    { source: "Instill 1 drop OD BID, then wash hands", ...eye, ...hand, before: false },
    { source: "Wash hands, instill 1 drop OD BID", ...eye, ...hand, before: true },
    { source: "Wash hands before instilling 1 drop OD BID", ...eye, ...hand, before: true },
    { source: "Wash hands after instilling 1 drop OD BID", ...eye, ...hand, before: false }
  ])("retains both clinical events through native and fresh wire input: $source", fixture => {
    const parsed = parseSig(fixture.source), saved = JSON.stringify(parsed);
    const execution = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      const row = projected.fhir[0], component = projected.fhirNext.step[0].component[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: fixture.value, unit: fixture.unit });
      expect(row.route?.coding?.[0]?.code).toBe(fixture.route);
      expect(row.site?.coding?.[0]?.code).toBe(fixture.site);
      expect(row.method?.text?.toLowerCase()).not.toBe(fixture.procedure);
      expect(component.timing?.repeat).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      const graph = parseInstructionGraphExtension(component.extension)!;
      expect(graph).toBeDefined();
      const procedures = graph.actions.filter(action => action.predicate.lemma === fixture.procedure);
      expect(procedures).toHaveLength(1);
      expect(procedures[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Site,
        coding: expect.objectContaining({ system: SNOMED, code: fixture.procedureSite })
      }));
      expect(procedures[0].args.some(argument => argument.quantity)).toBe(false);
      if (fixture.eventRelation) {
        expect(graph.actions).toHaveLength(1);
        expect(graph.primaryAdministrationSpan).toBeDefined();
        // The selected relation owns its authored word, including a Thai
        // word attached to the verb, rather than the surrounding whitespace.
        const start = fixture.source.indexOf(fixture.eventText!);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: fixture.eventRelation, toActionIndex: 0,
          span: { start, end: start + fixture.eventText!.length }
        }));
        const relation = graph.relations!.find(value => value.kind === fixture.eventRelation)!;
        expect(fixture.source.slice(relation.span!.start, relation.span!.end)).toBe(fixture.eventText);
        expect(graph.relations!.find(relation => relation.kind === fixture.eventRelation)?.fromActionIndex)
          .toBeUndefined();
      }
      const en = normalized(input, "en"), th = normalized(input, "th");
      expect(en.match(fixture.english)).toHaveLength(1);
      expect(th.split(fixture.thai)).toHaveLength(2);
      const procedureAt = en.toLowerCase().indexOf(fixture.procedure);
      const medicationAt = en.toLowerCase().indexOf(fixture.unit === "drop" ? "instill" : "use");
      expect(medicationAt).toBeGreaterThanOrEqual(0);
      expect(procedureAt < medicationAt).toBe(fixture.before);
      const procedureThaiAt = th.indexOf(fixture.thai);
      const medicationThaiAt = th.indexOf(fixture.unit === "drop" ? "หยอด" : "ใช้");
      expect(medicationThaiAt).toBeGreaterThanOrEqual(0);
      expect(procedureThaiAt < medicationThaiAt).toBe(fixture.before);
      if (fixture.site === "1290032005") {
        expect(en).toContain("right eye"); expect(th).toContain("ตาขวา");
        expect(en).not.toMatch(/wash (?:the )?right eye/iu);
      }
      expect(nextDueDoses(input, { ...execution, limit: fixture.frequency * 2 + 1 })
        .filter(time => Date.parse(time) < Date.parse("2026-01-07T00:00:00Z"))).toHaveLength(fixture.frequency * 2);
      expect(calculateTotalUnits({ dosage: input, ...execution, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.value * fixture.frequency * 2, unit: fixture.unit, quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["", "Instill "])("retains a cadenced successor without transferring its method to %s1 drop", head => {
    const source = head + "1 drop OD BID for 2 days; then wash hands daily for 3 days";
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(row.method?.text?.toLowerCase()).not.toBe("wash");
      expect(row.route?.coding?.[0]?.code).toBe(RouteCode["Ophthalmic route"]);
      expect(row.site?.coding?.[0]?.code).toBe("1290032005");
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const graph = parseInstructionGraphExtension(row.extension)!;
      expect(graph.actions.filter(action => action.predicate.lemma === "wash")).toHaveLength(1);
      for (const locale of ["en", "th"]) {
        const display = normalized(input, locale);
        const medication = locale === "en" ? "instill" : "หยอด";
        const procedure = locale === "en" ? "wash hands" : "ล้างมือ";
        expect(display.toLowerCase()).toContain(medication);
        expect(display.toLowerCase()).toContain(procedure);
        expect(display.toLowerCase().indexOf(procedure)).toBeGreaterThan(display.toLowerCase().indexOf(medication));
        expect(display.toLowerCase()).toContain("daily for 3 days");
        expect(display).toContain(locale === "en" ? "for 2 days" : "2 วัน");
      }
      const execution = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(input, { ...execution, limit: 8 })).toHaveLength(4);
      expect(calculateTotalUnits({ dosage: input, ...execution, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "drop", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps complete custom wording authority over the dose-led event order", () => {
    const parsed = parseSig("Wash hands after 1 drop OD BID");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      for (const locale of ["en", "th"]) {
        const standard = normalized(input, locale);
        let calls = 0;
        expect(formatSig(input, "long", { locale, realizationMode: "normalized", i18n: {
          formatLong: context => {
            calls++;
            expect(context.defaultText).toBe(standard);
            expect(context.formatDefault("long")).toBe(standard);
            expect(context.clause.dose).toMatchObject({ value: 1, unit: "drop" });
            return "Complete selected instruction.";
          }
        } })).toBe("Complete selected instruction.");
        expect(calls).toBe(1);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps measured material and unknown complete arguments within their selected procedure", () => {
    const material = parseInstructionActions("Wash hands with 5 mL water")[0];
    expect(material.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Substance, conceptId: "water",
      quantity: expect.objectContaining({ value: 5, unit: "mL" })
    }));
    expect(material.args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(false);
    const source = "Clean the marked crease and 1 pump";
    const opaque = parseInstructionActions(source)[0];
    expect(opaque.span).toEqual({ start: 0, end: source.length });
    expect(opaque.sourceText).toBe(source);
    expect(opaque.args.some(argument => argument.text.includes("marked crease") && argument.text.includes("1 pump"))).toBe(true);
  });
});

describe("qualified anatomy beside stock Thai primitive translations", () => {
  it.each([
    { site: "left upper arm", code: "40983000", stock: "ต้นแขน", expected: "ต้นแขนซ้าย" },
    { site: "right upper arm", code: "40983000", stock: "ต้นแขน", expected: "ต้นแขนขวา" },
    { site: "each upper arm", code: "40983000", stock: "ต้นแขน", expected: "แต่ละต้นแขน" },
    { site: "both thighs", code: "68367000", stock: "ต้นขา", expected: "ต้นขาทั้งสองข้าง" },
    { site: "each eye", code: "81745000", stock: "ตา", expected: "ตาทั้งสองข้าง" },
    { site: "each eye", code: "81745001", stock: "ตา", expected: "ตาทั้งสองข้าง" },
    { site: "each affected thigh", code: "68367000", stock: "ต้นขา", expected: "each affected thigh" }
  ])("preserves all site modifiers for $site / $code", fixture => {
    for (const wording of [fixture.stock, fixture.expected, "บริเวณที่แพทย์ระบุ"]) {
      const concept = { text: fixture.site, coding: [{ system: SNOMED, code: fixture.code }],
        _text: buildTranslationPrimitiveElement({ th: wording }) };
      const doseAndRate = [{ doseQuantity: { value: 1, unit: fixture.site === "each eye" ? "drop" : "pump" } }];
      const route = { coding: [{ system: SNOMED,
        code: fixture.site === "each eye" ? RouteCode["Ophthalmic route"] : RouteCode["Topical route"] }] };
      const timing = { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } };
      const r5 = { doseAndRate, route, timing, site: concept };
      const r6 = wire({ doseAndRate, route, timing, site: { concept } });
      const expected = wording === fixture.stock ? fixture.expected : wording;
      for (const input of [r5, r6, importCanonicalCourse(r5), importCanonicalCourse(r6)]) {
        const before = JSON.stringify(input);
        for (const style of ["short", "long"] as const) {
          const th = normalized(input, "th", style);
          expect(th).toContain(expected);
          expect(th.split(expected)).toHaveLength(2);
        }
        const projected = projectCanonicalCourse(importCanonicalCourse(input));
        expect(projected.fhir[0].site).toEqual(concept);
        expect(projected.fhirNext.step[0].component[0].site).toEqual({ concept });
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it.each([
    { site: "left upper arm", system: "urn:clinic:anatomy", code: "40983000" },
    { site: "clinician-marked patch", system: SNOMED, code: "40983000" },
    { site: "left knee", system: SNOMED, code: "40983000" }
  ])("does not replace selected wording without compatible complete anatomy: $site / $system", fixture => {
    const concept = { text: fixture.site, coding: [{ system: fixture.system, code: fixture.code }],
      _text: buildTranslationPrimitiveElement({ th: "แขน" }) };
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "pump" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] }, site: { concept } });
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      const th = normalized(input, "th");
      expect(th).toContain("แขน");
      expect(th).not.toContain("ต้นแขนซ้าย");
      expect(th).not.toContain("เข่าซ้าย");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].site).toEqual(concept);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("resolved coordinated anatomy translation plumbing", () => {
  it.each([
    { site: "dry and irritated skin", thai: "ผิวหนังที่แห้งและระคายเคือง" },
    { site: "dry and itchy skin", thai: "ผิวหนังที่แห้งและคัน" },
    { site: "dry, irritated, and itchy skin", display: "dry , irritated , and itchy skin", thai: "ผิวหนังที่แห้งและระคายเคืองและคัน" }
  ])("retains resolved complete wording with and without an anchor: $site", fixture => {
    for (const prefix of ["1 g ", "Apply 1 g to "]) {
      const source = prefix + fixture.site + " BID", parsed = parseSig(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const row = projectCanonicalCourse(course).fhir[0];
        expect.soft(row.site?.text).toBe(fixture.display ?? fixture.site);
        expect.soft(row.site?.coding).toBeUndefined();
        for (const style of ["short", "long"] as const) {
          const th = normalized(input, "th", style);
          expect.soft(th).toContain(fixture.thai);
          expect.soft(th.split(fixture.thai)).toHaveLength(2);
        }
        expect.soft(normalized(input, "en")).toContain(fixture.display ?? fixture.site);
        expect.soft(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z",
          from: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "g" });
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  });

  it.each(["dry and irritated skin", "unfamiliar and irritated skin"])(
    "preserves an explicitly supplied whole translation and opaque source: %s", site => {
      const concept = { text: site, _text: buildTranslationPrimitiveElement({ th: "บริเวณที่แพทย์ระบุ" }) };
      const input = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
        site: { concept }, route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] } });
      for (const current of views(input)) {
        const before = JSON.stringify(current);
        expect(normalized(current, "th")).toContain("บริเวณที่แพทย์ระบุ");
        expect(normalized(current, "th")).not.toContain("ผิวหนังที่แห้ง");
        expect(projectCanonicalCourse(importCanonicalCourse(current)).fhir[0].site).toEqual(concept);
        expect(JSON.stringify(current)).toBe(before);
      }
    });
});

describe("opaque nominal wording cannot donate a dosing event", () => {
  it.each([
    "รับประทาน 1 เม็ด วันละ 1 ครั้ง; เก็บในตู้เย็น",
    "รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง; เก็บในตู้เย็น"
  ])("keeps the complete detached unknown clause: %s", source => {
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
    const administration = parseSig(source.slice(0, source.indexOf(";")));
    const expectedDue = nextDueDoses(administration.meta.canonical.course!, { ...timing, limit: 2 });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect.soft(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const preview = normalized(input, locale);
        expect.soft(preview).toContain("เก็บในตู้เย็น");
        expect.soft(preview.split("เก็บในตู้เย็น")).toHaveLength(2);
        expect.soft(preview).not.toContain("in the evening");
        expect.soft(preview).not.toContain("ตอนเย็น");
      }
      expect.soft(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(expectedDue);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { primary: "รับประทาน 1 เม็ด วันละ 1 ครั้ง", join: " ", body: "เก็บในตู้เย็น" },
    { primary: "รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง", join: " ", body: "เก็บในตู้เย็น" },
    { primary: "รับประทาน 1 เม็ด วันละ 1 ครั้ง", join: " และ", body: "เก็บในตู้เย็น" },
    { primary: "รับประทาน 1 เม็ด วันละ 1 ครั้ง", join: " ", body: "เก็บในตู้เย็น 2-8 องศา" },
    { primary: "รับประทาน 1 เม็ด วันละ 1 ครั้ง", join: " และ", body: "เก็บในตู้เย็น 2-8 องศา" },
    { primary: "รับประทาน 1 เม็ด วันละ 1 ครั้ง", join: "; ", body: "เก็บในตู้เย็น 2-8 องศา" }
  ])("keeps complete opaque adjunct wording without donating an event or quantity: $body ($join)", fixture => {
    const source = fixture.primary + fixture.join + fixture.body, parsed = parseSig(source);
    const original = JSON.stringify(parsed);
    const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
    const expectedDue = nextDueDoses(parseSig(fixture.primary).meta.canonical.course!, { ...timing, limit: 2 });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect.soft(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(members[0].amounts?.[0]?.quantity?.range).toBeUndefined();
      expect.soft(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect.soft(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const preview = normalized(input, locale);
        expect.soft(preview).toContain(fixture.body);
        expect.soft(preview.split(fixture.body)).toHaveLength(2);
        expect.soft(preview).not.toContain("in the evening");
        expect.soft(preview).not.toContain("ตอนเย็น");
      }
      expect.soft(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(expectedDue);
      expect.soft(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps an explicit medication adjunct after an unknown body", () => {
    const source = "รับประทาน 1 เม็ด วันละ 1 ครั้ง เก็บในตู้เย็น ตอนเย็น";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual([EventTiming.Evening]);
      for (const locale of ["en", "th"]) {
        expect(normalized(input, locale)).toContain("เก็บในตู้เย็น");
        expect(normalized(input, locale).split("เก็บในตู้เย็น")).toHaveLength(2);
      }
      expect(normalized(input, "th")).toContain("ตอนเย็น");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a separately authored registered evening schedule", () => {
    const parsed = parseSig("รับประทาน 1 เม็ด วันละ 1 ครั้ง; ตอนเย็น");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual([EventTiming.Evening]);
      expect(normalized(input, "th")).toContain("ตอนเย็น");
    }
  });
});


describe("resolved anatomy wording inside spatial targets", () => {
  it.each([
    { target: "dry and irritated skin", thai: "ผิวหนังที่แห้งและระคายเคือง" },
    { target: "dry and itchy skin", thai: "ผิวหนังที่แห้งและคัน" }
  ])("retains all resolved target modifiers under the relation: $target", fixture => {
    const source = "Apply 1 g around " + fixture.target + " BID", parsed = parseSig(source), saved = JSON.stringify(parsed);
    const concept = { text: "around " + fixture.target,
      extension: [buildBodySiteSpatialRelationExtension({ relationText: "around", targetText: fixture.target })!] };
    const fields = { doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    const r5 = { ...fields, site: concept };
    const r6 = wire({ ...fields, site: { concept } });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext), r5, r6]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect.soft(row.site?.text).toBe("around " + fixture.target);
      expect.soft(parseBodySiteSpatialRelationExtension(row.site)).toMatchObject({
        relationText: "around", targetText: fixture.target
      });
      for (const style of ["short", "long"] as const) {
        const th = normalized(input, "th", style);
        expect.soft(th).toContain("รอบ" + fixture.thai);
        expect.soft(th.split(fixture.thai)).toHaveLength(2);
        expect.soft(th).not.toContain(fixture.target);
      }
      expect.soft(normalized(input, "en")).toContain(fixture.target);
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "g" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains explicit complete translation above composed anatomy", () => {
    const concept = { text: "around dry and irritated skin",
      _text: buildTranslationPrimitiveElement({ th: "บริเวณที่คลินิกกำหนด" }),
      extension: [buildBodySiteSpatialRelationExtension({ relationText: "around", targetText: "dry and irritated skin" })!] };
    const fields = { doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      route: { coding: [{ system: SNOMED, code: RouteCode["Topical route"] }] } };
    for (const input of [{ ...fields, site: concept }, wire({ ...fields, site: { concept } })]) {
      const before = JSON.stringify(input);
      expect(normalized(input, "th")).toContain("บริเวณที่คลินิกกำหนด");
      expect(normalized(input, "th")).not.toContain("ผิวหนังที่แห้ง");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].site).toEqual(concept);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("registered uncoded procedural site modifiers", () => {
  it("retains the selected text-only head and composes its registered focus once", () => {
    const siteCodeMap = { shoulders: { text: "shoulders", i18n: { th: "ไหล่ทั้งสองข้าง" } } };
    const before = JSON.stringify(siteCodeMap);
    const selected = resolveBodySitePhrase("both shoulders only", siteCodeMap,
      { allowTerminalModifierInheritance: true })!;
    expect(selected.definition).toBe(siteCodeMap.shoulders);
    expect(selected.coding).toBeUndefined();
    expect(selected.siteI18n?.th).toBe("ไหล่ทั้งสองข้างเท่านั้น");
    expect(selected.nominalModifiers).toEqual(["both", "only"]);
    expect(JSON.stringify(siteCodeMap)).toBe(before);
  });

  it("keeps an exact complete provider definition ahead of modifier composition", () => {
    const siteCodeMap = {
      shoulders: { text: "shoulders", i18n: { th: "ป้ายของส่วนฐาน" } },
      "both shoulders only": { text: "both shoulders only", i18n: { th: "บริเวณที่กำหนด" } }
    };
    const selected = resolveBodySitePhrase("both shoulders only", siteCodeMap,
      { allowTerminalModifierInheritance: true })!;
    expect(selected.definition).toBe(siteCodeMap["both shoulders only"]);
    expect(selected.nominalModifiers).toBeUndefined();
    const parsed = parseSig("Clean both shoulders only", { siteCodeMap });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const text = normalized(input, "th");
      expect(text).toContain("บริเวณที่กำหนด");
      expect(text).not.toContain("ป้ายของส่วนฐาน");
      expect(text).toContain("ทำความสะอาดบริเวณที่กำหนด");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("does not turn an unregistered nominal into selected anatomy", () => {
    const source = "Clean both unknownzones only";
    const siteCodeMap = { shoulders: { text: "shoulders", i18n: { th: "ไหล่ทั้งสองข้าง" } } };
    const selected = resolveBodySitePhrase("both unknownzones only", siteCodeMap,
      { allowTerminalModifierInheritance: true })!;
    expect(selected.definition).toBeUndefined();
    expect(selected.coding).toBeUndefined();
    expect(selected.siteI18n).toBeUndefined();
    const parsed = parseSig(source, { siteCodeMap });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(normalized(input, "en")).toContain("both unknownzones only");
    }
  });
});


describe("registered clinical adjuncts beside an opaque instruction body", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } },
    eventClock: { PC: "13:00", HS: "22:00", C: "12:00" } };
  it.each([
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง เก็บในตู้เย็น เมื่อมีอาการปวด", body: "เก็บในตู้เย็น", prn: true, cap: false },
    { source: "Take 1 tablet daily store in refrigerator as needed for pain", body: "store in refrigerator", prn: true, cap: false },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง เก็บในตู้เย็น ไม่เกินวันละ 4 เม็ด", body: "เก็บในตู้เย็น", prn: false, cap: true },
    { source: "Take 1 tablet daily store in refrigerator max 4 tablets daily", body: "store in refrigerator", prn: false, cap: true },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง เก็บในตู้เย็น เมื่อมีอาการปวด ไม่เกินวันละ 4 เม็ด", body: "เก็บในตู้เย็น", prn: true, cap: true },
    { source: "Take 1 tablet daily store in refrigerator as needed for pain max 4 tablets daily", body: "store in refrigerator", prn: true, cap: true }
  ])("retains the selected PRN and maximum alongside unknown source: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], projected = projectCanonicalCourse(course).fhir[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      if (fixture.prn) {
        expect.soft(member.asNeeded).toBe(true);
        expect.soft(projected.asNeededFor?.[0]?.coding?.[0]?.code).toBe("22253000");
      } else expect(member.asNeeded).not.toBe(true);
      if (fixture.cap) {
        expect.soft(member.limits).toHaveLength(1);
        expect.soft(member.limits?.[0]).toMatchObject(
          { scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } });
      } else expect(member.limits).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const preview = normalized(input, locale).toLowerCase();
        expect(preview).toContain(fixture.body);
        expect(preview.split(fixture.body)).toHaveLength(2);
        if (fixture.prn) expect.soft(preview).toContain(locale === "en" ? "as needed" :
          fixture.source.startsWith("Take") ? "เมื่อปวด" : "เมื่อมีอาการ");
      }
      if (!fixture.prn) {
        expect(nextDueDoses(input, { ...timing, limit: 2 }))
          .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { primary: "Take 1 tablet daily", body: "store in refrigerator 2-8 C" },
    { primary: "Take 1 tablet daily", body: "store in refrigerator 2-8 degrees C" },
    { primary: "Take 1 tablet daily", body: "store in refrigerator 2-8°C" },
    { primary: "Take 1 tablet daily", body: "store in refrigerator 2-8 °C" },
    { primary: "รับประทาน 1 เม็ด วันละ 1 ครั้ง", body: "เก็บในตู้เย็น 2-8 องศา" }
  ])("retains an unrecognized numeric nominal without inventing an event: $body", fixture => {
    const source = fixture.primary + " " + fixture.body, parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.amounts?.[0]?.quantity.range).toBeUndefined();
      expect.soft(member.schedule?.recurrence?.anchors).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const preview = normalized(input, locale).toLowerCase();
        expect.soft(preview).toContain(fixture.body.toLowerCase());
        expect.soft(preview.split(fixture.body.toLowerCase())).toHaveLength(2);
        expect.soft(preview).not.toContain(locale === "en" ? "with meals" : "พร้อมอาหาร");
      }
      expect.soft(nextDueDoses(input, { ...timing, limit: 2 }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { tail: "หลังอาหาร", separator: "", anchor: EventTiming["After Meal"], clock: "13:00", english: "after meals" },
    { tail: "หลังอาหาร", separator: " ", anchor: EventTiming["After Meal"], clock: "13:00", english: "after meals" },
    { tail: "ก่อนนอน", separator: "", anchor: EventTiming["Before Sleep"], clock: "22:00", english: "at bedtime" },
    { tail: "ก่อนนอน", separator: " ", anchor: EventTiming["Before Sleep"], clock: "22:00", english: "at bedtime" }
  ])("keeps a complete registered event after opaque wording ($separator$tail)", fixture => {
    const source = "รับประทาน 1 เม็ด วันละ 1 ครั้ง เป็นเวลา 7 วัน เก็บในตู้เย็น" + fixture.separator + fixture.tail;
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(member.schedule?.recurrence?.anchors).toEqual([fixture.anchor]);
      expect(member.schedule?.recurrence?.courseLength?.value).toBe(7);
      expect.soft(nextDueDoses(input, { ...timing, limit: 10 })).toEqual(
        Array.from({ length: 7 }, (_, day) => "2027-01-0" + (day + 1) + "T" + fixture.clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 10, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const preview = normalized(input, locale);
        expect(preview).toContain("เก็บในตู้เย็น");
        expect(preview.split("เก็บในตู้เย็น")).toHaveLength(2);
        expect.soft(preview).toContain(locale === "en" ? fixture.english : fixture.tail);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "Take 1 tablet daily store in refrigerator 2-8 C; with meals", body: "store in refrigerator 2-8 C",
      anchor: EventTiming.Meal },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง เก็บในตู้เย็น 2-8 องศาหลังอาหาร", body: "เก็บในตู้เย็น 2-8 องศา",
      anchor: EventTiming["After Meal"] }
  ])("retains a separately governed event after an unrecognized numeric nominal: $source", fixture => {
    const parsed = parseSig(fixture.source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect.soft(course.stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual([fixture.anchor]);
      for (const locale of ["en", "th"]) expect.soft(normalized(input, locale).toLowerCase()).toContain(fixture.body.toLowerCase());
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("unspaced registered bedtime weekday restrictions", () => {
  it.each([
    { day: "จันทร์", excludedIndex: 0, separator: "", locale: undefined },
    { day: "จันทร์", excludedIndex: 0, separator: "", locale: "th" },
    { day: "จันทร์", excludedIndex: 0, separator: " ", locale: undefined },
    { day: "พฤหัสบดี", excludedIndex: 3, separator: "", locale: "th" }
  ])("retains the selected bedtime and weekday: $day/$separator/$locale", fixture => {
    const source = "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน งดยามื้อก่อนนอน" +
      fixture.separator + "วัน" + fixture.day;
    const parsed = parseSig(source, fixture.locale ? { locale: fixture.locale } : undefined);
    const original = JSON.stringify(parsed);
    const days = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
    const expected = days.flatMap((day, index) => (index === fixture.excludedIndex ? ["08:00"] : ["08:00", "22:00"])
      .map(clock => day + "T" + clock + ":00+00:00"));
    const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      eventClock: { MORN: "08:00", HS: "22:00" } };
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(nextDueDoses(input, { ...options, limit: 16 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 13, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toMatch(locale === "th" ? /งด/iu : /withhold/iu);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("complete clinical timing after opaque numeric and joined nominals", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } },
    eventClock: { MORN: "09:00", HS: "22:00", C: "12:00" } };

  it.each([
    { source: "Take 1 tablet daily store in refrigerator 2-8 C bedtime for 7 days",
      body: "store in refrigerator 2-8 C", anchor: EventTiming["Before Sleep"], clock: "22:00" },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง เก็บในตู้เย็น 2-8 องศา เช้า เป็นเวลา 7 วัน",
      body: "เก็บในตู้เย็น 2-8 องศา", anchor: EventTiming.Morning, clock: "09:00" },
    { source: "Take 1 tablet daily for 7 days store in refrigerator 2-8 C bedtime",
      body: "store in refrigerator 2-8 C", anchor: EventTiming["Before Sleep"], clock: "22:00" },
    { source: "Take 1 tablet daily for 7 days store in refrigerator 2-8 C morning",
      body: "store in refrigerator 2-8 C", anchor: EventTiming.Morning, clock: "09:00" },
    { source: "Take 1 tablet daily for 7 days store in refrigerator 2-8 degrees C bedtime",
      body: "store in refrigerator 2-8 degrees C", anchor: EventTiming["Before Sleep"], clock: "22:00" },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง เป็นเวลา 7 วัน เก็บในตู้เย็น 2-8 องศา เช้า",
      body: "เก็บในตู้เย็น 2-8 องศา", anchor: EventTiming.Morning, clock: "09:00" },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง เป็นเวลา 7 วัน เก็บในตู้เย็น 2-8 องศา ก่อนนอน",
      body: "เก็บในตู้เย็น 2-8 องศา", anchor: EventTiming["Before Sleep"], clock: "22:00" }
  ])("retains a complete later event without reinterpreting the numeric nominal: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.amounts?.[0]?.quantity.range).toBeUndefined();
      expect.soft(member.schedule?.recurrence?.anchors).toEqual([fixture.anchor]);
      expect(member.schedule?.recurrence?.courseLength?.value).toBe(7);
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect.soft(nextDueDoses(input, { ...timing, limit: 10 })).toEqual(
        Array.from({ length: 7 }, (_, day) => "2027-01-0" + (day + 1) + "T" + fixture.clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 10, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const preview = normalized(input, locale).toLowerCase();
        expect(preview).toContain(fixture.body.toLowerCase());
        expect(preview.split(fixture.body.toLowerCase())).toHaveLength(2);
        expect(preview).not.toContain(locale === "en" ? "with meals" : "พร้อมอาหาร");
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { tail: "วันละ 1 ครั้ง", frequency: 1, period: 1, unit: "d", quantity: 7 },
    { tail: "ทุกวัน", frequency: 1, period: 1, unit: "d", quantity: 7 },
    { tail: "ทุก 6 ชั่วโมง", frequency: 1, period: 6, unit: "h", quantity: 28 }
  ])("retains a complete joined cadence after unknown wording: $tail", fixture => {
    const source = "รับประทาน 1 เม็ด เป็นเวลา 7 วัน เก็บในตู้เย็น" + fixture.tail;
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({
        period: fixture.period, periodUnit: fixture.unit, courseLength: { value: 7 }
      });
      if (fixture.unit === "d") expect(member.schedule?.recurrence?.frequency).toBe(fixture.frequency);
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect(nextDueDoses(input, { ...timing, limit: 40 })).toHaveLength(fixture.quantity);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 10, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.quantity, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const preview = normalized(input, locale);
        expect(preview).toContain("เก็บในตู้เย็น");
        expect(preview.split("เก็บในตู้เย็น")).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains an ambiguously attached storage duration without inventing a medication course", () => {
    const source = "รับประทาน 1 เม็ด วันละ 1 ครั้ง เก็บในตู้เย็นเป็นเวลา 7 วัน";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      for (const locale of ["en", "th"]) expect(normalized(input, locale)).toContain("เก็บในตู้เย็นเป็นเวลา 7 วัน");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
describe("selected product administration methods", () => {
  it.each(["Use shampoo daily", "Use shampoo daily then rinse with water"])(
    "realizes the selected product method once for %s", source => {
      const parsed = parseSig(source, { locale: "en" });
      const rinse = source.includes("rinse");
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = fresh(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.method?.text).toBe("Use shampoo");
        expect(member.amounts).toBeUndefined();
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        const en = normalized(input), th = normalized(input, "th");
        expect(en.match(/\buse\b/gi)).toHaveLength(1);
        expect(en.match(/\bshampoo\b/gi)).toHaveLength(1);
        expect(th).toContain("สระวันละครั้ง");
        expect(th).not.toContain("ใช้.");
        if (rinse) {
          expect(en).toMatch(/rinse with water/i);
          expect(th).toContain("ล้างด้วยน้ำ");
        }
        expect(input).toEqual(before);
      }
    }
  );
});


describe("complete PRN nominals before opaque action fallback", () => {
  const reason = "intrusive thoughts or unable to work";
  const warning = "do not take unlisted adjunct or eat for 30 minutes";
  it.each([
    { lead: "prn", warning: false },
    { lead: "as needed for", warning: false },
    { lead: "prn", warning: true },
    { lead: "as needed for", warning: true }
  ])("keeps unknown indications separate from adjacent warning source: $lead / $warning", fixture => {
    const source = "1 tab po " + fixture.lead + " " + reason + (fixture.warning ? "; " + warning : "");
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].asNeededFor).toEqual([{ text: "intrusive thoughts" }, { text: "unable to work" }]);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.opaqueSpans?.map(span => span.text) ?? []).toEqual([]);
      const output = normalized(input).toLowerCase();
      expect(output.split(reason)).toHaveLength(2);
      expect(output.split("unable to work")).toHaveLength(2);
      if (fixture.warning) {
        expect(course.stages[0].administrations[0].asNeeded).toBe(true);
        expect(graph?.sourceText).toBe(source);
        expect(graph?.relations ?? []).toEqual([]);
        const duration = { role: "duration", relation: "for", quantity: { value: 30, unit: "min" } };
        expect(graph?.actions).toMatchObject([
          { predicate: { lemma: "take" }, polarity: "negate", args: [
            { role: "object", text: "unlisted adjunct" }, duration
          ] },
          { predicate: { lemma: "eat-food" }, polarity: "negate", polaritySource: "shared", args: [duration] }
        ]);
        const object = graph!.actions[0].args[0];
        expect(object.relation).toBeUndefined();
        expect(object.coding).toBeUndefined();
        expect(object.codings ?? []).toEqual([]);
        expect(output.split("do not take unlisted adjunct for 30 minutes; do not eat food for 30 minutes")).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
    }
  });
});


describe("review691 retained activity, boundary, and location facts", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const activity = (concept: NonNullable<FhirR6Dosage["method"]>, value = 30, code = "min", system = "http://unitsofmeasure.org") => wire({
    ...oral, timing: { repeat: { ...daily, extension: [{
      url: TIMING_ACTIVITY_WINDOW_EXTENSION_URL, extension: [
        { url: "relation", valueCode: "after" }, { url: "activity", valueCodeableConcept: concept },
        { url: "offset", valueQuantity: { value, code, system } }
      ]
    }] } }
  });
  const spatial = (relationText: string, sourceText?: string, targetText?: string, translatedDisplay = false) => wire({
    method: { text: "Apply" }, route: { text: "topical" },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }], timing: { repeat: daily },
    site: { concept: { extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
      { url: "relationText", valueString: relationText },
      ...(sourceText ? [{ url: "sourceText", valueString: sourceText }] : []),
      ...(targetText ? [{ url: "targetText", valueString: targetText }] : []),
      { url: "target", valueCodeableConcept: { coding: [{ system: SNOMED, code: "82169009", display: "Left knee",
        ...(translatedDisplay ? { _display: buildTranslationPrimitiveElement({ th: "หัวเข่าซ้ายที่กำหนด" }) } : {})
      }] } }
    ] }] } }
  });

  it.each([undefined, "graded exercise"])("keeps translation-only activity timing beside authored base %s", text => {
    const concept = { ...(text ? { text } : {}), _text: buildTranslationPrimitiveElement({ es: "ejercicio" }) };
    const source = activity(concept), saved = JSON.stringify(source);
    for (const input of views(source)) {
      const native = importCanonicalCourse(input);
      expect(native.stages[0].administrations[0].schedule?.recurrence?.activityTiming)
        .toMatchObject([{ relation: "after", activity: { text: text ?? "ejercicio", i18n: { es: "ejercicio" } }, offset: 30 }]);
      expect(normalized(input)).toContain("30 minutes after " + (text ?? "ejercicio"));
      expect(normalized(input, "th")).toContain(text ?? "ejercicio");
      const timing = projectCanonicalCourse(native).fhirNext.step[0].component[0].timing;
      expect(timing?.event).toBeUndefined();
      expect(timing?.repeat?.timeOfDay).toBeUndefined();
      expect(timing?.repeat?.extension).toContainEqual(source.step[0].component[0].timing!.repeat!.extension![0]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    { value: 90, code: "s", system: "http://unitsofmeasure.org", offset: 1.5 },
    { value: 1.5, code: "min", system: "http://unitsofmeasure.org", offset: 1.5 },
    { value: 90, code: "s", system: "urn:clinic:time", offset: undefined }
  ])("preserves activity offset $value $code under $system", fixture => {
    const source = activity({ text: "physiotherapy" }, fixture.value, fixture.code, fixture.system);
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const native = importCanonicalCourse(input);
      expect(native.stages[0].administrations[0].schedule?.recurrence?.activityTiming?.[0].offset).toBe(fixture.offset);
      expect(normalized(input)).toContain(fixture.offset === undefined ? "after physiotherapy" : "1.5 minutes after physiotherapy");
      if (fixture.offset === undefined) expect(normalized(input)).not.toContain("1.5 minutes");
      expect(projectCanonicalCourse(native).fhirNext.step[0].component[0].timing?.repeat?.extension)
        .toContainEqual(source.step[0].component[0].timing!.repeat!.extension![0]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([undefined, 2])("retains an external boundary description unless a displacement point is known: %s", value => {
    const start = { contextDefinition: "dialysis", offsetDuration: {
      ...(value === undefined ? {} : { value }), unit: "days", code: "d", system: "http://unitsofmeasure.org"
    }, text: "After the first dialysis session" };
    const source: FhirR6DosageInstruction = { step: [{ start, component: [{ ...oral, timing: { repeat: daily } }] }] };
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      expect(importCanonicalCourse(input).stages[0].start?.description).toBe(start.text);
      for (const locale of ["en", "th"]) {
        const preview = normalized(input, locale);
        if (value === undefined) expect(preview).toContain(start.text);
        else if (locale === "en") expect(preview).toContain("2 days after dialysis");
      }
      expect(normalized(input)).toContain("Timing requires review");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].start).toEqual(start);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([
    { relation: "medial to", source: undefined },
    { relation: "medial to", source: "medial to the clinician-marked left knee" },
    { relation: "around", source: undefined }
  ])("keeps a retained spatial location for $relation with source=$source", fixture => {
    const source = spatial(fixture.relation, fixture.source), saved = JSON.stringify(source);
    for (const input of views(source)) {
      const native = importCanonicalCourse(input);
      expect(native.stages[0].administrations[0].siteSpatialRelation)
        .toMatchObject({ relationText: fixture.relation, targetCoding: { code: "82169009" } });
      const en = normalized(input), th = normalized(input, "th");
      if (fixture.source) {
        expect(en).toContain(fixture.source);
        expect(th).toContain(fixture.source);
      } else if (fixture.relation === "around") {
        expect(en).toContain("around the left knee");
        expect(th).toContain("รอบเข่าซ้าย");
      } else {
        expect(en).toContain("medial to Left knee");
        expect(th).toContain("medial to เข่าซ้าย");
      }
      expect(projectCanonicalCourse(native).fhirNext.step[0].component[0].site).toEqual(source.step[0].component[0].site);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([undefined, "right arm"])("uses only the selected spatial Coding's translation with independent target %s", targetText => {
    const source = spatial("around", undefined, targetText, true), saved = JSON.stringify(source);
    for (const input of views(source)) {
      const preview = normalized(input, "th");
      if (targetText === undefined) expect(preview).toContain("หัวเข่าซ้ายที่กำหนด");
      else expect(preview).not.toContain("หัวเข่าซ้ายที่กำหนด");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].site)
        .toEqual(source.step[0].component[0].site);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each(["physiotherapy", "gentle physiotherapy"])("keeps an authored activity qualifier while translating an equivalent display: %s", text => {
    const source = activity({ text, coding: [{ system: "urn:clinic:activity", code: "physio", display: "Physiotherapy",
      _display: buildTranslationPrimitiveElement({ th: "กายภาพบำบัดที่กำหนด" }) }] });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      expect(normalized(input)).toContain("30 minutes after " + text);
      const th = normalized(input, "th");
      expect(th).toContain(text === "physiotherapy" ? "กายภาพบำบัดที่กำหนด" : text);
      if (text !== "physiotherapy") expect(th).not.toContain("กายภาพบำบัดที่กำหนด");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing?.repeat?.extension)
        .toContainEqual(source.step[0].component[0].timing!.repeat!.extension![0]);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it.each([undefined, "total", "per-target"] as const)("distinguishes counted total and per-target wording without changing arithmetic: %s", allocation => {
    const source = wire({ doseAndRate: [{ doseQuantity: { value: 1, unit: "pump" } }],
      site: { concept: { text: "both elbows" } }, timing: { repeat: daily },
      ...(allocation ? { modifierExtension: [{ url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: allocation }] } : {}) });
    const saved = JSON.stringify(source);
    for (const input of views(source)) {
      const admin = importCanonicalCourse(input).stages[0].administrations[0];
      expect(admin.targetCount).toBe(2);
      expect(admin.doseAllocation).toBe(allocation ?? "total");
      expect(normalized(input).includes("each of the elbows")).toBe(allocation === "per-target");
      expect(normalized(input, "th").includes("ข้อศอกข้างละ")).toBe(allocation === "per-target");
      if (allocation === "per-target") {
        for (const locale of ["en", "th"]) {
          const generated = normalized(input, locale);
          const reparsed = parseSig(generated, { locale });
          const administration = reparsed.meta.canonical.course!.stages[0].administrations[0];
          expect(reparsed.fhir[0].doseAndRate?.[0]?.doseQuantity, generated).toMatchObject({ value: 1, unit: "pump" });
          expect(reparsed.fhir[0].site?.coding?.[0]?.code, generated).toBe("127949000:272741003=51440002");
          expect(reparsed.fhir[0].route).toBeUndefined();
          expect(reparsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
          expect(administration.targetCount).toBe(2);
          expect(administration.doseAllocation).toBe("per-target");
          expect(reparsed.meta.canonical.clauses.flatMap(clause => clause.leftovers)).toEqual([]);
          expect(reparsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
          expect(calculateTotalUnits({ dosage: reparsed, durationValue: 1, durationUnit: "d",
            from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(2);
          expect(reparsed.input).toBe(generated);
        }
      }
      expect(calculateTotalUnits({ dosage: input, durationValue: 1, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }).totalUnits)
        .toBe(allocation === "per-target" ? 2 : 1);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });
});
