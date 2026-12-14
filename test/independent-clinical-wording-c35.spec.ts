import { describe, expect, it } from "vitest";
import * as ReviewC35 from "../src/index";
import * as ReviewC35Graph from "../src/instruction-graph-fhir";
import * as ReviewC35Translations from "../src/fhir-translations";

describe("C35 native typed ownership and independent clinical wording", () => {
  const A = ReviewC35.AdviceArgumentRole, R = ReviewC35.AdviceRelation;
  const fresh = <T,>(value: T): T => structuredClone(value);
  const daily = { frequency: 1, period: 1, periodUnit: ReviewC35.FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, value: string) => ReviewC35.withPrimitiveTranslation(undefined, locale, value);
  function views(row: ReviewC35.FhirDosage) {
    const original = fresh([row]);
    const r6 = fresh(ReviewC35.toDosageDetails(original));
    const native = ReviewC35.importCanonicalCourse(r6);
    const projected = ReviewC35.projectCanonicalCourse(native);
    return [original, r6, native, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  function call(time: ReviewC35.AdviceArgument): ReviewC35.FhirDosage {
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication" },
      sourceText: "", span: { start: 0, end: 0 }, args: [
        { role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }, time
      ]
    }] };
    return { extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
  }

  it("I06 keeps a measured lead on a complete Thai weekday label", () => {
    for (const label of ["ก่อน 08:00", "ก่อน 08:00 ทุกวันจันทร์", "15 นาทีก่อน 08:00 ทุกวันจันทร์"]) {
      const row = call({ role: A.Time, text: "08:00", normalized: "08:00", relation: R.Before,
        quantity: { value: 15, unit: "min" }, i18n: { th: label } });
      for (const input of views(row)) {
        for (const realizationMode of ["normalized", "roundtrip"] as const) {
          const text = ReviewC35.formatSig(input, "long", { locale: "th", realizationMode });
          expect.soft(text, label).toMatch(/15\s*นาที/u);
          expect.soft(text.match(/15\s*นาที/gu) ?? [], label).toHaveLength(1);
          expect.soft(text).toContain("08:00");
          if (label.includes("วันจันทร์")) expect.soft(text).toContain("วันจันทร์");
        }
      }
    }
  });

  it("M05 uses a complete translated cadence and retains an untranslated restriction", () => {
    const source = "15 minutes before 08:00 every day";
    for (const label of ["ก่อน 08:00 ทุกวัน", "ก่อน 08:00", "ก่อน 08:00 ทุก 2 วัน"]) {
      const row = call({ role: A.Time, text: source, normalized: "08:00", relation: R.Before,
        quantity: { value: 15, unit: "min" }, i18n: { th: label } });
      for (const input of views(row)) {
        const text = ReviewC35.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (label.endsWith("ทุกวัน")) {
          expect.soft(text).toMatch(/15\s*นาที/u);
          expect.soft(text).toContain("ทุกวัน");
          expect.soft(text).not.toContain("every day");
        } else expect.soft(text).toContain(source);
        expect.soft(text.match(/08:00/gu) ?? []).toHaveLength(1);
      }
    }
  });

  it("I07 requires a declared round owner across native and fresh wire views", () => {
    const sourceText = "Rinse 10 mL before 08:00";
    for (const binding of ["absent", "index", "span", "empty", "disjoint"] as const) {
      const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
        force: ReviewC35.AdviceForce.Instruction, predicate: { lemma: "rinse", semanticClass: "cleanse" },
        sourceText, span: { start: 0, end: sourceText.length }, args: [
          { role: A.Amount, text: "10 mL", quantity: { value: 10, unit: "mL" } },
          { role: A.Time, relation: R.Before, text: "08:00", normalized: "08:00:00" }
        ]
      }], ...(binding === "span" ? { primaryAdministrationSpan: { start: 0, end: 5 } } :
        binding === "disjoint" ? { primaryAdministrationSpan: { start: 50, end: 55 } } :
        binding === "index" ? { primaryOwnership: { administrationActionIndex: 0 } } :
        binding === "empty" ? { primaryOwnership: {} } : {}) };
      const row = { doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
        timing: { repeat: daily }, extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
      for (const [view, input] of views(row).entries()) {
        for (const clock of ["07:00", "09:00"]) {
          const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1,
            frequencyDefaults: { byFrequency: { "freq:1/d": [clock] }, byCode: { QD: [clock] } } };
          let due: string[] | undefined, error: unknown;
          try { due = ReviewC35.nextDueDoses(input, query); } catch (caught) { error = caught; }
          if (clock === "09:00" && binding === "index") {
            expect.soft(error, JSON.stringify({ binding, view, clock })).toMatchObject({ code: "timing-required" });
          } else {
            expect.soft(error).toBeUndefined();
            expect.soft(due?.[0], JSON.stringify({ binding, view, clock })).toContain("T" + clock);
          }
        }
        const wire = ReviewC35.projectCanonicalCourse(ReviewC35.importCanonicalCourse(input)).fhir[0];
        const saved = ReviewC35Graph.parseInstructionGraphExtension(wire.extension);
        expect.soft(saved?.actions[0].args[1]).toMatchObject(graph.actions[0].args[1]);
        expect.soft(saved?.primaryOwnership).toEqual(graph.primaryOwnership);
      }
    }
  });

  it("I08 retains an authored driving trigger beside its independent Time", () => {
    for (const qualified of [false, true]) for (const timed of [false, true]) {
      const effect = "May cause drowsiness", drive = "do not drive or operate machinery";
      const guard = qualified ? "If affected when standing" : "If affected";
      const sourceText = effect + ". " + guard + ", " + drive;
      const start = sourceText.indexOf(guard);
      const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
        force: ReviewC35.AdviceForce.Warning, modality: ReviewC35.AdviceModality.May, polarity: ReviewC35.AdvicePolarity.Affirm,
        predicate: { lemma: "cause", semanticClass: "effect" },
        args: [{ role: A.Object, text: "drowsiness", conceptId: "drowsiness" }],
        sourceText: effect, span: { start: 0, end: effect.length }
      }, {
        force: ReviewC35.AdviceForce.Warning, polarity: ReviewC35.AdvicePolarity.Negate,
        predicate: { lemma: "drive", semanticClass: "activity" },
        args: [{ role: A.Object, text: "or operate machinery", normalized: "or operate machinery" }],
        sourceText: drive, span: { start: sourceText.indexOf(drive), end: sourceText.length }
      }], relations: [{ kind: R.If, toActionIndex: 1, text: guard, span: { start, end: start + guard.length },
        condition: { role: A.Condition, text: "affected" },
        ...(timed ? { conditionTiming: { role: A.Time, relation: R.After, text: "breakfast", normalized: "CM",
          i18n: { en: "breakfast", th: "อาหารเช้า" } } } : {}) }] };
      const row = { ...dose, timing: { repeat: daily },
        additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "418954008" }] }],
        extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
      for (const input of views(row)) {
        for (const locale of ["en", "th"]) {
          const text = ReviewC35.formatSig(input, "long", { locale, realizationMode: "normalized" });
          if (qualified) expect.soft(text, JSON.stringify({ qualified, timed, locale })).toContain("when standing");
          else expect.soft(text).not.toContain("when standing");
          if (timed) expect.soft(text).toContain(locale === "en" ? "breakfast" : "อาหารเช้า");
          expect.soft(text.match(locale === "en" ? /do not drive/giu : /ห้ามขับ/gu) ?? []).toHaveLength(1);
        }
      }
    }
  });

  it("M09 audits a site reference using its own language evidence", () => {
    const display = "แผลด้านซ้าย";
    for (const declared of [false, true]) {
      const sourceText = "Take 1 tablet daily";
      const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en",
        actions: [{ force: ReviewC35.AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "ingest" },
          sourceText, span: { start: 0, end: sourceText.length },
          args: [{ role: A.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } }] }],
        primaryOwnership: { administrationActionIndex: 0 } };
      const row = { ...dose, timing: { repeat: daily },
        siteReference: { reference: "BodyStructure/wound", display, ...(declared ? { _display: tr("en", "left wound") } : {}) },
        extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
      for (const input of views(row)) {
        const text = ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect.soft(text).toContain(declared ? "left wound" : display);
        expect.soft(ReviewC35.hasUntranslatedText(input, "en")).toBe(!declared);
      }
    }
  });

  it("M10 audits independent unit qualifiers on both recurrence offsets", () => {
    for (const field of ["startOffset", "endOffset"]) for (const mode of ["plain", "english", "translated"]) {
      const _unit = mode === "plain" ? undefined : mode === "english" ? tr("en-GB", "elapsed hours") :
        ReviewC35.withPrimitiveTranslation(tr("en-GB", "elapsed hours"), "th", "ชั่วโมงที่ผ่านไป");
      const row: ReviewC35.FhirR6DosageInstruction = { step: [{ component: [
        { ...dose, timing: { repeat: { ...daily, [field]: { value: 2, unit: "h", code: "h", ...(_unit ? { _unit } : {}) } } } }
      ] }] };
      const native = ReviewC35.importCanonicalCourse(fresh(row));
      for (const input of [row, native, fresh(ReviewC35.projectCanonicalCourse(native).fhirNext)]) {
        expect.soft(ReviewC35.hasUntranslatedText(input, "th"), field + mode).toBe(mode === "english");
        expect.soft(ReviewC35.hasUntranslatedText(input, "en-GB"), field + mode).toBe(false);
        if (mode !== "plain") expect.soft(ReviewC35.formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" })).toContain("elapsed hours");
      }
    }
  });

  it("M10 keeps the independent offset qualifier through fresh R5 bridges", () => {
    for (const field of ["startOffset", "endOffset"]) for (const translated of [false, true]) {
      const unit = translated ? ReviewC35.withPrimitiveTranslation(tr("en", "elapsed hours"), "th", "ชั่วโมงที่ผ่านไป")
        : tr("en", "elapsed hours");
      const row: ReviewC35.FhirR6DosageInstruction = { step: [{ component: [
        { ...dose, timing: { repeat: { ...daily, [field]: { value: 2, unit: "h", code: "h", _unit: unit } } } }
      ] }] };
      const r5 = fresh(ReviewC35.projectCanonicalCourse(ReviewC35.importCanonicalCourse(row)).fhir);
      const recovered = ReviewC35.importCanonicalCourse(r5);
      for (const input of [r5, recovered, fresh(ReviewC35.projectCanonicalCourse(recovered).fhirNext)]) {
        expect.soft(ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("elapsed hours");
        expect.soft(ReviewC35.hasUntranslatedText(input, "th")).toBe(!translated);
        expect.soft(ReviewC35.hasUntranslatedText(input, "en")).toBe(false);
        if (translated) expect.soft(ReviewC35.formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("ชั่วโมงที่ผ่านไป");
      }
    }
  });

  it("M11 retains the explicit language of an independently named activity", () => {
    const text = "your weekly balance class";
    for (const declared of [false, true]) {
      const activity = { text, ...(declared ? { _text: ReviewC35Translations.withPrimitiveLanguage(undefined, "en") } : {}) };
      const row = { ...dose, timing: { repeat: { ...daily, extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
        extension: [{ url: "relation", valueCode: "before" }, { url: "activity", valueCodeableConcept: activity }]
      }] } } };
      for (const input of views(row)) {
        expect.soft(ReviewC35.hasUntranslatedText(input, "en-US"), String(declared)).toBe(!declared);
        expect.soft(ReviewC35.hasUntranslatedText(input, "th")).toBe(true);
        const retained = ReviewC35.importCanonicalCourse(input).stages[0].administrations[0]
          .schedule?.recurrence?.activityTiming?.[0].activity;
        expect.soft(retained?.sourceLocale).toBe(declared ? "en" : undefined);
        expect.soft(retained && Object.prototype.hasOwnProperty.call(retained, "sourceLocale")).toBe(declared);
        expect.soft(ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(text);
      }
    }
  });

  it("M17 keeps an unlabelled argument without a selected relation independent of its authored warning", () => {
    const sourceText = "Do not drive until reviewed";
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Warning, polarity: ReviewC35.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, sourceText,
      span: { start: 0, end: sourceText.length },
      args: [{ role: A.Condition, text: "", coding: { system: "urn:clinic:findings", code: "postural" } }]
    }] };
    for (const input of views({ extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] })) {
      const text = ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain(sourceText);
      expect(text).not.toContain("unspecified");
      expect(text).not.toContain("dizziness");
    }
  });

  it("M17 retains the original warning and audits its wording in default and replay previews", () => {
    const sourceText = "Do not drive until reviewed";
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Warning, polarity: ReviewC35.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, sourceText,
      span: { start: 0, end: sourceText.length },
      args: [{ role: A.Condition, relation: R.If, text: "",
        coding: { system: "urn:clinic:findings", code: "postural" } }]
    }] };
    for (const input of views({ extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] })) {
      for (const locale of ["en", "th"]) for (const mode of ["default", "normalized", "roundtrip"] as const) {
        const options = mode === "default" ? { locale } : { locale, realizationMode: mode };
        const text = ReviewC35.formatSig(input, "long", options);
        expect.soft(text).toContain(sourceText);
        expect.soft(text).toContain(locale === "en" ? "if unspecified" : "ไม่ระบุค่า");
        expect.soft(text).not.toMatch(/dizziness|เวียนศีรษะ/iu);
      }
      expect.soft(ReviewC35.hasUntranslatedText(input, "en")).toBe(false);
      expect.soft(ReviewC35.hasUntranslatedText(input, "th")).toBe(true);
      expect.soft(ReviewC35.importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
    }
  });

  it("M17 preserves a condition whose local coding has no supplied label", () => {
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Instruction, polarity: ReviewC35.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, sourceText: "", span: { start: 0, end: 0 },
      args: [{ role: A.Condition, relation: R.If, text: "", coding: { system: "urn:clinic:findings", code: "postural" } }]
    }] };
    const row = { extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
    for (const input of views(row)) {
      const text = ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect.soft(text).toMatch(/do not drive.*if.*unspecified/iu);
      expect.soft(text).not.toContain("dizziness");
      const thai = ReviewC35.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(thai).toContain("ไม่ระบุค่า");
      expect.soft(thai).not.toContain("เวียนศีรษะ");
      expect.soft(ReviewC35.importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
    }
  });
  it("M17 retains a typed label-free If without inventing a finding", () => {
    const sourceText = "Do not drive";
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Warning, polarity: ReviewC35.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, sourceText,
      span: { start: 0, end: sourceText.length }, args: [{ role: A.Condition, relation: R.If, text: "" }]
    }] };
    for (const input of views({ extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] })) {
      expect.soft(ReviewC35.formatSig(input, "long", { locale: "en" })).toMatch(/do not drive.*if unspecified/iu);
      const thai = ReviewC35.formatSig(input, "long", { locale: "th" });
      expect.soft(thai).toContain("ไม่ระบุค่า");
      expect.soft(thai).not.toContain("เวียนศีรษะ");
      expect.soft(ReviewC35.importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
    }
  });
});

import * as C35Provider from "../src/index";
import * as C35ProviderGraph from "../src/instruction-graph-fhir";

describe("C35 provider warning ownership", () => {
  const freshProvider = <T,>(value: T): T => structuredClone(value);
  function providerViews(graph: C35Provider.CanonicalInstructionGraph) {
    const row = { extension: [C35ProviderGraph.buildInstructionGraphExtension(graph)!] };
    const r5 = freshProvider([row]);
    const r6 = freshProvider(C35Provider.toDosageDetails(r5));
    const native = C35Provider.importCanonicalCourse(r6);
    const projection = C35Provider.projectCanonicalCourse(native);
    return [r5, r6, native, freshProvider(projection.fhir), freshProvider(projection.fhirNext)];
  }

  it.each(["selected", "registered", "unrelated"] as const)(
    "preserves the actual %s warning provider and its independent unknown If", provider => {
      const original = C35Provider.getInstructionActionLocaleAdapter("th");
      const translated = "ห้ามขับรถจนกว่าจะได้รับการทบทวน";
      const seen: Array<{ locale: string; predicate: string }> = [];
      if (provider !== "selected") C35Provider.registerInstructionActionLocaleAdapter({
        ...original, renderNegated: (input, words) => {
          seen.push({ locale: input.locale, predicate: input.frame.predicate.lemma });
          if (provider === "registered" && input.frame.predicate.lemma === "drive") return translated;
          return original.renderNegated(input, words);
        }
      });
      try {
        const sourceText = "Do not drive until reviewed";
        const graph: C35Provider.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
          force: C35Provider.AdviceForce.Warning, polarity: C35Provider.AdvicePolarity.Negate,
          predicate: { lemma: "drive", semanticClass: "activity",
            ...(provider === "selected" ? { i18n: { th: "ขับรถจนกว่าจะได้รับการทบทวน" } } : {}) },
          sourceText, span: { start: 0, end: sourceText.length },
          args: [{ role: C35Provider.AdviceArgumentRole.Condition, relation: C35Provider.AdviceRelation.If,
            text: "", coding: { system: "urn:clinic:findings", code: "postural" } }]
        }] };
        for (const input of providerViews(graph)) {
          for (const mode of ["default", "normalized", "roundtrip"] as const) {
            const text = C35Provider.formatSig(input, "long",
              mode === "default" ? { locale: "th" } : { locale: "th", realizationMode: mode });
            expect.soft(text).toContain(provider === "unrelated" ? sourceText : "จนกว่าจะได้รับการทบทวน");
            expect.soft(text).toContain("ไม่ระบุค่า");
            expect.soft(text).not.toContain("เวียนศีรษะ");
            if (provider !== "unrelated") expect.soft(text).not.toContain("until reviewed");
          }
          expect.soft(C35Provider.hasUntranslatedText(input, "th")).toBe(provider === "unrelated");
          expect.soft(C35Provider.importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
        }
        if (provider !== "selected")
          expect(seen.some(item => item.predicate === "drive" && item.locale === "th")).toBe(true);
      } finally {
        if (provider !== "selected") C35Provider.registerInstructionActionLocaleAdapter(original);
      }
    }
  );
});
