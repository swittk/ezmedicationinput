import { describe, expect, it } from "vitest";
import { buildActionExtension } from "../src/instruction-graph-fhir";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, importCanonicalCourse,
  projectCanonicalCourse, toDosageDetails, toFhirR5Dosages, nextDueDoses,
  calculateTotalUnits, hasUntranslatedText,
  type AdviceFrame, type CanonicalInstructionGraph, type FhirDosage,
  type FhirR6DosageInstruction, type FhirExtension
} from "../src/index";

import { setDosageCondition, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/index";

import * as ReleaseGraph627484 from "../src";
describe("FULL6280349120 selected guards, amount wording and companion coverage", () => {
  const api = ReleaseGraph627484;
  const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const graphs: Array<{
    id: string; finding: string; r5: FhirDosage; graph: CanonicalInstructionGraph;
    expected: { label?: string; action: string; direct: boolean; breakfast?: number; actionPhrase?: string };
  }> = [
    JSON.parse("{\"id\":\"I05-direct-separate-action-deadline\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If dizzy, call the clinic before breakfast\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If dizzy, call the clinic before breakfast\"}]}]}}]},\"graph\":{\"sourceText\":\"If dizzy, call the clinic before breakfast\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}},{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"span\":{\"start\":33,\"end\":42}}],\"span\":{\"start\":10,\"end\":42},\"sourceText\":\"call the clinic before breakfast\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy\",\"span\":{\"start\":0,\"end\":8},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"action\":\"call the clinic\",\"direct\":true,\"breakfast\":2,\"actionPhrase\":\"call the clinic before breakfast\"}}"),
    JSON.parse("{\"id\":\"I05-direct-guard-already-timed\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If dizzy before breakfast, call the clinic\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If dizzy before breakfast, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If dizzy before breakfast, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":27,\"end\":42},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy before breakfast\",\"span\":{\"start\":0,\"end\":25},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"action\":\"call the clinic\",\"direct\":true,\"breakfast\":1,\"actionPhrase\":\"call the clinic\"}}"),
    JSON.parse("{\"id\":\"I05-replay-separate-action-deadline\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If dizzy, do not drive before breakfast\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"relation\":\"if\",\"sourceText\":\"If dizzy, do not drive before breakfast\",\"span\":{\"start\":0,\"end\":39},\"args\":[{\"role\":\"condition\",\"text\":\"dizzy\",\"relation\":\"if\",\"span\":{\"start\":3,\"end\":8}},{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"span\":{\"start\":30,\"end\":39}}]}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy\",\"span\":{\"start\":0,\"end\":8},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"action\":\"do not drive\",\"direct\":false,\"breakfast\":2,\"actionPhrase\":\"do not drive before breakfast\"}}"),
    JSON.parse("{\"id\":\"I05-replay-guard-already-timed\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If dizzy before breakfast, do not drive\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"relation\":\"if\",\"sourceText\":\"If dizzy before breakfast, do not drive\",\"span\":{\"start\":0,\"end\":39},\"args\":[{\"role\":\"condition\",\"text\":\"dizzy before breakfast\",\"relation\":\"if\",\"span\":{\"start\":3,\"end\":25}}]}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy before breakfast\",\"span\":{\"start\":0,\"end\":25},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"action\":\"do not drive\",\"direct\":false,\"breakfast\":1,\"actionPhrase\":\"do not drive\"}}")
  ];
  for (const fixture of graphs) it(fixture.id, () => {
    const original = structuredClone(fixture);
    const row = fresh(fixture.r5);
    (row.extension ??= []).push(api.buildInstructionGraphExtension(fixture.graph)!);
    const saved = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    const r6 = api.projectCanonicalCourse(native).fhirNext;
    const adapter = api.getInstructionActionLocaleAdapter("en");
    const missingHook = fixture.finding === "I03";
    if (missingHook) api.registerInstructionActionLocaleAdapter({ ...adapter, renderConditionMeasurement: undefined });
    try {
      for (const input of [native, fresh([row]), fresh(r6)]) {
        const before = structuredClone(input);
        const member = api.importCanonicalCourse(input).stages[0].administrations[0];
        const graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(graph.sourceText).toBe(fixture.graph.sourceText);
        expect(graph.relations).toMatchObject(fixture.graph.relations!);
        const text = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const en = text.toLowerCase();
        expect(en.split(fixture.expected.action)).toHaveLength(2);
        if (missingHook) {
          expect(api.getInstructionActionLocaleAdapter("en").renderConditionMeasurement).toBeUndefined();
          expect(en).toContain(fixture.expected.label!.toLowerCase());
          expect(text).toContain("90 mmHg");
          expect(en.match(/sbp\s*<\s*90\s*mmhg/g)).toHaveLength(1);
          expect(en.match(/\b90\b/g)).toHaveLength(1);
          if (fixture.expected.direct) expect(en).toContain(fixture.graph.sourceText.toLowerCase());
        } else {
          expect(en).toContain(fixture.expected.actionPhrase!);
          expect(en.match(/before breakfast/g)).toHaveLength(fixture.expected.breakfast!);
          expect(en.match(/if dizzy before breakfast/g)).toHaveLength(1);
          if (fixture.expected.breakfast === 2) {
            expect(en).toContain(fixture.graph.sourceText.toLowerCase() + " (if dizzy before breakfast)");
          } else expect(en.match(/dizzy/g)).toHaveLength(1);
        }
        expect(input).toStrictEqual(before);
      }
    } finally {
      if (missingHook) api.registerInstructionActionLocaleAdapter(adapter);
    }
    expect(row).toStrictEqual(saved);
    expect(fixture).toStrictEqual(original);
  });

  const views = (source: FhirR6DosageInstruction) => {
    const native = api.importCanonicalCourse(fresh(source));
    return [native, fresh(source), fresh(api.projectCanonicalCourse(native).fhirNext)];
  };
  const boundaries: Array<{
    id: string; r6: FhirR6DosageInstruction; expected: { whole: string | null; event: string | null };
  }> = [
    JSON.parse("{\"id\":\"I06-display-and-whole\",\"finding\":\"I06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"end\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"dialysis\",\"display\":\"Dialysis session\"}]},\"offsetDuration\":{\"value\":2,\"unit\":\"hours\",\"system\":\"http://unitsofmeasure.org\",\"code\":\"h\"},\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Two hours after the second dialysis session.\"}]}]}}}]},\"expected\":{\"whole\":\"Two hours after the second dialysis session.\",\"event\":\"Dialysis session\"}}"),
    JSON.parse("{\"id\":\"I06-display-only\",\"finding\":\"I06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"end\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"dialysis\",\"display\":\"Dialysis session\"}]},\"offsetDuration\":{\"value\":2,\"unit\":\"hours\",\"system\":\"http://unitsofmeasure.org\",\"code\":\"h\"}}}]},\"expected\":{\"whole\":null,\"event\":\"Dialysis session\"}}"),
    JSON.parse("{\"id\":\"I06-code-and-whole\",\"finding\":\"I06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"end\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"dialysis\"}]},\"offsetDuration\":{\"value\":2,\"unit\":\"hours\",\"system\":\"http://unitsofmeasure.org\",\"code\":\"h\"},\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Two hours after the second dialysis session.\"}]}]}}}]},\"expected\":{\"whole\":\"Two hours after the second dialysis session.\",\"event\":null}}")
  ];
  for (const fixture of boundaries) it(fixture.id, () => {
    for (const input of views(fixture.r6)) {
      const before = structuredClone(input);
      const stage = api.importCanonicalCourse(input).stages[0];
      expect(stage.end).toMatchObject({ anchor: "coded-event", displacement: { value: 2, code: "h" },
        contextCode: fixture.r6.step![0].end!.contextCode });
      expect(stage.administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const { whole, event } = fixture.expected;
      if (whole) {
        expect(en.split(whole)).toHaveLength(2);
        expect(en).not.toContain("2 hours after " + whole);
      } else expect(en).not.toContain("second dialysis");
      expect(en.split("2 hours after " + (event ?? "the event"))).toHaveLength(2);
      expect(input).toStrictEqual(before);
    }
  });

  const expressions: Array<{
    id: string; r6: FhirR6DosageInstruction;
    expected: { field: "doseExpression" | "rateExpression"; targets: Array<{ label: string | null; detail: string }> };
  }> = [
    JSON.parse("{\"id\":\"I07-translated-pair\",\"finding\":\"I07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"initialProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Loading phase\"}]}]}}},{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"ongoingProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Maintenance phase\"}]}]}}}]}]}]},\"expected\":{\"field\":\"rateExpression\",\"targets\":[{\"label\":\"Loading phase\",\"detail\":\"initialProtocol\"},{\"label\":\"Maintenance phase\",\"detail\":\"ongoingProtocol\"}]}}"),
    JSON.parse("{\"id\":\"I07-dose-pair\",\"finding\":\"I07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseExpression\":{\"language\":\"text/cql\",\"expression\":\"initialProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Loading phase\"}]}]}}},{\"doseExpression\":{\"language\":\"text/cql\",\"expression\":\"ongoingProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Maintenance phase\"}]}]}}}]}]}]},\"expected\":{\"field\":\"doseExpression\",\"targets\":[{\"label\":\"Loading phase\",\"detail\":\"initialProtocol\"},{\"label\":\"Maintenance phase\",\"detail\":\"ongoingProtocol\"}]}}"),
    JSON.parse("{\"id\":\"I07-single-translated\",\"finding\":\"I07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"initialProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Loading phase\"}]}]}}}]}]}]},\"expected\":{\"field\":\"rateExpression\",\"targets\":[{\"label\":\"Loading phase\",\"detail\":\"initialProtocol\"}]}}"),
    JSON.parse("{\"id\":\"I07-no-roles\",\"finding\":\"I07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"initialProtocol\"}},{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"ongoingProtocol\"}}]}]}]},\"expected\":{\"field\":\"rateExpression\",\"targets\":[{\"label\":null,\"detail\":\"initialProtocol\"},{\"label\":null,\"detail\":\"ongoingProtocol\"}]}}")
  ];
  for (const fixture of expressions) it(fixture.id, () => {
    for (const input of views(fixture.r6)) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const { field, targets } = fixture.expected;
      const kind = field === "doseExpression" ? "dose" : "rate";
      expect(member.amounts).toHaveLength(targets.length);
      let previous = -1;
      targets.forEach(({ label, detail }, i) => {
        const amount = member.amounts![i];
        expect(field === "doseExpression" ? amount.expression : amount.rateExpression)
          .toMatchObject({ language: "text/cql", expression: detail });
        expect(amount.quantity).toBeUndefined();
        expect(en.toLowerCase()).toContain("unevaluated " + kind + " expression: " + detail.toLowerCase());
        expect(en.split(detail)).toHaveLength(2);
        const position = en.indexOf(detail);
        expect(position).toBeGreaterThan(previous);
        if (label) {
          expect(amount.role).toMatchObject(fixture.r6.step![0].component![0].doseAndRate![i].type!);
          expect(en.split(label)).toHaveLength(2);
          expect(en.indexOf(label)).toBeGreaterThan(previous);
          expect(en.indexOf(label)).toBeLessThan(position);
        } else expect(en).not.toMatch(/Loading phase|Maintenance phase|Rate \(/i);
        previous = position;
      });
      expect(input).toStrictEqual(before);
    }
  });

  const audit: Array<{
    id: string; finding: string; r6: FhirR6DosageInstruction;
    expected: { thaiMissing: boolean; englishLabel: string | null; thaiLabel: string | null };
  }> = [
    JSON.parse("{\"id\":\"B04-foreign\",\"finding\":\"B04\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"g\"}}],\"method\":{\"text\":\"Apply\"},\"site\":{\"reference\":{\"reference\":\"BodyStructure/application-site\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Skin beside the dressing\"}]}]}}}}]}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":\"Skin beside the dressing\",\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B04-supplied\",\"finding\":\"B04\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"g\"}}],\"method\":{\"text\":\"Apply\"},\"site\":{\"reference\":{\"reference\":\"BodyStructure/application-site\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Skin beside the dressing\"}]},{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ผิวหนังข้างผ้าปิดแผล\"}]}]}}}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":\"Skin beside the dressing\",\"thaiLabel\":\"ผิวหนังข้างผ้าปิดแผล\"}}"),
    JSON.parse("{\"id\":\"B04-identifier\",\"finding\":\"B04\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"g\"}}],\"method\":{\"text\":\"Apply\"},\"site\":{\"reference\":{\"reference\":\"BodyStructure/application-site\"}}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B04-covered-concept\",\"finding\":\"B04\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"g\"}}],\"method\":{\"text\":\"Apply\"},\"site\":{\"reference\":{\"reference\":\"BodyStructure/application-site\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Skin beside the dressing\"}]}]}},\"concept\":{\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"368208006\",\"display\":\"Left upper arm structure\"}]}}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B05-local-first\",\"finding\":\"B05\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"},\"type\":{\"coding\":[{\"system\":\"urn:clinic:role\",\"code\":\"prescription\"},{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered after dialysis\"}]}}]}]}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":\"Ordered after dialysis\",\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B05-standard-first\",\"finding\":\"B05\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"},\"type\":{\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered after dialysis\"},{\"system\":\"urn:clinic:role\",\"code\":\"prescription\"}]}}]}]}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":\"Ordered after dialysis\",\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B05-stock\",\"finding\":\"B05\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"},\"type\":{\"coding\":[{\"system\":\"urn:clinic:role\",\"code\":\"prescription\"},{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered\"}]}}]}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B05-supplied\",\"finding\":\"B05\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"},\"type\":{\"coding\":[{\"system\":\"urn:clinic:role\",\"code\":\"prescription\"},{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered after dialysis\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"สั่งให้ใช้หลังฟอกไต\"}]}]}}]}}]}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":\"Ordered after dialysis\",\"thaiLabel\":\"สั่งให้ใช้หลังฟอกไต\"}}"),
    JSON.parse("{\"id\":\"B06-foreign\",\"finding\":\"B06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"puff\"}}],\"_patientInstruction\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Use the spacer\"}]}]}}]}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B06-supplied\",\"finding\":\"B06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"puff\"}}],\"_patientInstruction\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Use the spacer\"}]},{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้กระบอกพ่นยา\"}]}]}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B06-primitive-id\",\"finding\":\"B06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"puff\"}}],\"_patientInstruction\":{\"id\":\"only\"}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B06-language-only\",\"finding\":\"B06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"puff\"}}],\"_patientInstruction\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/language\",\"valueCode\":\"en\"}]}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B07-foreign\",\"finding\":\"B07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"contextReference\":{\"reference\":\"Appointment/first-dressing\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"First dressing change\"}]}]}}}}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":\"First dressing change\",\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B07-supplied\",\"finding\":\"B07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"contextReference\":{\"reference\":\"Appointment/first-dressing\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"First dressing change\"}]},{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การเปลี่ยนแผลครั้งแรก\"}]}]}}}}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":\"First dressing change\",\"thaiLabel\":\"การเปลี่ยนแผลครั้งแรก\"}}"),
    JSON.parse("{\"id\":\"B07-identifier\",\"finding\":\"B07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"contextReference\":{\"reference\":\"Appointment/first-dressing\"}}}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}")
  ];
  for (const fixture of audit) it(fixture.id, () => {
    for (const input of views(fixture.r6)) {
      const before = structuredClone(input);
      const stage = api.importCanonicalCourse(input).stages[0];
      const member = stage.administrations[0];
      const source = fixture.r6.step![0].component![0];
      expect(member.amounts?.[0].quantity).toMatchObject(source.doseAndRate![0].doseQuantity!);
      if (fixture.finding === "B04") expect(member.siteReference).toMatchObject(source.site!.reference!);
      if (fixture.finding === "B05") expect(member.amounts?.[0].role).toMatchObject(source.doseAndRate![0].type!);
      if (fixture.finding === "B06") {
        expect(member.patientInstruction).toBeUndefined();
        expect(member.provenance?.data).toMatchObject({ _patientInstruction: source._patientInstruction });
      }
      if (fixture.finding === "B07")
        expect(stage.start?.contextReference).toMatchObject(fixture.r6.step![0].start!.contextReference!);
      const { thaiMissing, englishLabel, thaiLabel } = fixture.expected;
      if (englishLabel) expect(api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(englishLabel);
      if (thaiLabel || fixture.finding === "B05" && thaiMissing)
        expect(api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain(thaiLabel ?? englishLabel!);
      if (fixture.finding !== "B05") expect(api.hasUntranslatedText(input, "en")).toBe(false);
      expect(api.hasUntranslatedText(input, "th")).toBe(thaiMissing);
      expect(input).toStrictEqual(before);
    }
  });
});
