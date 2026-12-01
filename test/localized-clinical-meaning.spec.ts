import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, EventTiming, FhirPeriodUnit,
  parseSig, formatSig, importCanonicalCourse, projectCanonicalCourse,
  calculateTotalUnits, nextDueDoses, buildInstructionGraphExtension, parseInstructionGraphExtension,
  realizeInstructionGraph, type CanonicalInstructionGraph, type FhirR6Dosage,
  type FhirR6DosageInstruction
} from "../src/index";
import { resolveBodySitePhrase } from "../src/body-site-grammar";
import { buildBodySiteSpatialRelationExtension } from "../src/body-site-spatial";
import { registerSigLocalization, resolveSigLocalization } from "../src/i18n";
import { getPrimitiveTranslation } from "../src/fhir-translations";
import {
  TIMING_OFFSET_MIN_EXTENSION_URL, TIMING_OFFSET_MAX_EXTENSION_URL,
  TIMING_ACTIVITY_WINDOW_EXTENSION_URL
} from "../src/fhir";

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
      expect(normalized(projected.fhirNext, "th")).toContain(thai + (focus ? "เท่านั้น" : ""));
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
      type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" }] },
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
        expect(normalized(input)).toContain("Ordered dose: REGISTERED[1 to 2 tablets]");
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
        expect(normalized(input, "th")).toContain(expected);
        expect(normalized(input, "th", "short")).toContain(expected);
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
      expect(normalized(input, "th")).toContain("ให้ยาตามขั้นตอนนี้ทั้งหมด " + count + " ครั้ง");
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
    for (const input of views(source)) {
      const text = normalized(input);
      expect(text).toContain("as needed (onset reason needs review)");
      if (withHeadache) expect(text).toContain("or as needed for headache");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor).toEqual(reasons);
    }
  });
});
