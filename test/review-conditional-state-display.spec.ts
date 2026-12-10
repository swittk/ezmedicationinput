import { describe, expect, it } from "vitest";

import * as ReleaseGraph627484 from "../src";

import { measurementConditionWordingCovered as covered627886 } from "../src/instruction-graph";
import { ENGLISH_COURSE as course627886 } from "../src/locales/course/en";

describe("FULL6278860982 selected guards and clock choices", () => {
  const api = ReleaseGraph627484;
  const fresh = <V>(value: V): V => JSON.parse(JSON.stringify(value));
  const query = {"orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":2,"from":"2027-01-01T00:00:00Z"};
  const graphs: Array<{
    id: string; finding: string; r5: ReleaseGraph627484.FhirDosage;
    graph: ReleaseGraph627484.CanonicalInstructionGraph;
    expected: { phrase?: string; selectedRow?: string; selectedBody?: string; timed?: boolean;
      complete?: boolean; conflict?: boolean; english?: string; thai?: string | null };
  }> = [
    JSON.parse("{\"id\":\"B02-qualified-threshold\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":100,\"end\":115},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"span\":{\"start\":0,\"end\":98},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"selectedBody\":\"SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"complete\":true,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-extended-threshold\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":142,\"end\":157},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level\",\"span\":{\"start\":0,\"end\":140},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level, call the clinic\",\"selectedBody\":\"SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level\",\"complete\":true,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-missing-unit\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":95,\"end\":110},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat\",\"span\":{\"start\":0,\"end\":93},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90 after resting and before taking the morning dose while seated with both feet flat\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"selectedBody\":\"SBP < 90 after resting and before taking the morning dose while seated with both feet flat\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-decimal-neighbor\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":102,\"end\":117},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"span\":{\"start\":0,\"end\":100},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"selectedBody\":\"SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-buried-comparison\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":124,\"end\":139},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"span\":{\"start\":0,\"end\":122},\"condition\":{\"role\":\"condition\",\"text\":\"the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"selectedBody\":\"the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I06-sole-display\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"}]}}]},\"expected\":{\"conflict\":false,\"english\":\"dizziness\",\"thai\":null}}"),
    JSON.parse("{\"id\":\"I06-qualified-display\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness on standing\"}]}}]},\"expected\":{\"conflict\":false,\"english\":\"dizziness on standing\",\"thai\":null}}"),
    JSON.parse("{\"id\":\"I06-selected-wording\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"}],\"i18n\":{\"en\":\"dizziness while standing\",\"th\":\"คลินิกระบุอาการเวียนหัวขณะยืน\"}}}]},\"expected\":{\"conflict\":false,\"english\":\"dizziness while standing\",\"thai\":\"คลินิกระบุอาการเวียนหัวขณะยืน\"}}"),
    JSON.parse("{\"id\":\"I06-two-distinct-displays\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}]}}]},\"expected\":{\"conflict\":true,\"english\":\"dizziness\",\"thai\":null}}"),
    JSON.parse("{\"id\":\"I06-known-no-display\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"}]}}]},\"expected\":{\"conflict\":false,\"english\":\"dizziness\",\"thai\":\"เวียนศีรษะ\"}}"),
  ];

  for (const fixture of graphs) it(fixture.id, () => {
    const original = structuredClone(fixture);
    const row = fresh(fixture.r5);
    (row.extension ??= []).push(api.buildInstructionGraphExtension(fixture.graph)!);
    const originalRow = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    const projected = api.projectCanonicalCourse(native);
    for (const input of [native, fresh([row]), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      const graph = member.syntax!.instructionGraph!;
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const text = en.toLowerCase();
      const expected = fixture.expected;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(graph.sourceText).toBe(fixture.graph.sourceText);
      expect(graph.actions).toMatchObject(fixture.graph.actions);
      expect(graph.relations).toMatchObject(fixture.graph.relations!);
      expect(api.nextDueDoses(input, query)).toStrictEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      if (fixture.finding === "I06") {
        expect(text.match(/call the clinic/g)).toHaveLength(1);
        if (expected.conflict) {
          expect(text).not.toMatch(/dizz|eruption of skin|rash/);
          expect(th).not.toMatch(/เวียนศีรษะ|ผื่น/);
        } else {
          expect(text).toContain("if " + expected.english!);
          expect(text.match(/dizz/g)).toHaveLength(1);
          if (expected.thai) expect(th.split(expected.thai)).toHaveLength(2);
          else expect(th).not.toContain("เวียนศีรษะ");
        }
      } else {
        // These selected direct rows keep the complete condition and action.
        // A stale or unrelated reading cannot discharge the live comparison.
        const selected = expected.selectedRow!.toLowerCase();
        expect(text.split(selected)).toHaveLength(2);
        expect(text.match(/call the clinic/g)).toHaveLength(1);
        const condition = graph.relations![0].condition!;
        expect(covered627886(condition, "en", expected.selectedBody)).toBe(expected.complete);
        const inLabel = (selected.match(/sbp < 90 mmhg/g) ?? []).length;
        expect(text.match(/sbp < 90 mmhg/g)).toHaveLength(inLabel + (expected.complete ? 0 : 1));
        if (expected.timed) {
          expect(text.match(/before breakfast/g)).toHaveLength(1);
          expect(text).not.toContain("call the clinic before breakfast");
          expect(text).toContain("sbp < 90 mmhg");
        } else expect(text).not.toContain("breakfast");
      }
      if (fixture.id === "I06-sole-display") {
        for (const returned of ["", "Complete clinic wording."]) {
          let calls = 0;
          const provider: NonNullable<NonNullable<ReleaseGraph627484.FormatOptions["i18n"]>["formatLong"]> =
            (context) => {
              calls++;
              expect(context.defaultText).toBe(en);
              expect(context.formatDefault("long")).toBe(en);
              expect(context.formatDefault("long")).toBe(en);
              return returned;
            };
          expect(api.formatSig(input, "long", { locale: "en", realizationMode: "normalized",
            i18n: { formatLong: provider } })).toBe(returned);
          expect(calls).toBe(1);
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(originalRow);
    expect(fixture).toStrictEqual(original);
  });

  const states: Array<{
    id: string; condition: ReleaseGraph627484.MedicationCondition; r5: ReleaseGraph627484.FhirDosage;
    expected: { english: string; thai?: string; positive?: boolean };
  }> = [
    JSON.parse("{\"id\":\"B03-itching-positive\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal itching\",\"text\":\"vaginal itching\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"34363003\",\"display\":\"Pruritus of vagina\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you have vaginal itching\",\"thai\":\"คันช่องคลอด\",\"positive\":true}}"),
    JSON.parse("{\"id\":\"B03-itching-negative\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal itching\",\"text\":\"vaginal itching\",\"expected\":false,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"34363003\",\"display\":\"Pruritus of vagina\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you do not have vaginal itching\",\"thai\":\"คันช่องคลอด\",\"positive\":false}}"),
    JSON.parse("{\"id\":\"B03-discharge-positive\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal discharge\",\"text\":\"vaginal discharge\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271939006\",\"display\":\"Vaginal discharge\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you have vaginal discharge\",\"thai\":\"ตกขาว\",\"positive\":true}}"),
    JSON.parse("{\"id\":\"B03-discharge-negative\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal discharge\",\"text\":\"vaginal discharge\",\"expected\":false,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271939006\",\"display\":\"Vaginal discharge\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you do not have vaginal discharge\",\"thai\":\"ตกขาว\",\"positive\":false}}"),
    JSON.parse("{\"id\":\"B03-bleeding-positive\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"abnormal vaginal bleeding\",\"text\":\"abnormal vaginal bleeding\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"301822002\",\"display\":\"Abnormal vaginal bleeding\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you have abnormal vaginal bleeding\",\"thai\":\"เลือดออกผิดปกติทางช่องคลอด\",\"positive\":true}}"),
    JSON.parse("{\"id\":\"B03-bleeding-negative\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"abnormal vaginal bleeding\",\"text\":\"abnormal vaginal bleeding\",\"expected\":false,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"301822002\",\"display\":\"Abnormal vaginal bleeding\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you do not have abnormal vaginal bleeding\",\"thai\":\"เลือดออกผิดปกติทางช่องคลอด\",\"positive\":false}}"),
    JSON.parse("{\"id\":\"B03-nominal-fasting-control\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"fasting\",\"text\":\"fasting\",\"expected\":false},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if not fasting\"}}"),
    JSON.parse("{\"id\":\"B03-outer-not-control\",\"finding\":\"B03\",\"condition\":{\"kind\":\"not\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal itching\",\"text\":\"vaginal itching\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"34363003\",\"display\":\"Pruritus of vagina\"}}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"unless you have vaginal itching\",\"thai\":\"คันช่องคลอด\"}}"),
  ];
  for (const fixture of states) it(fixture.id, () => {
    const original = structuredClone(fixture);
    const row = fresh(fixture.r5);
    api.setDosageCondition(row, fresh(fixture.condition));
    const originalRow = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    const projected = api.projectCanonicalCourse(native);
    for (const input of [native, fresh([row]), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject(fixture.condition);
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase().split(fixture.expected.english)).toHaveLength(2);
      expect(en.toLowerCase()).not.toContain("not you have");
      if (fixture.expected.thai) {
        const th = api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        const prefix = fixture.condition.kind === "not" ? "เว้นแต่ " :
          fixture.expected.positive ? "เฉพาะเมื่อ " : "เฉพาะเมื่อ ไม่ ";
        expect(th).toContain(prefix + fixture.expected.thai);
      }
      if (fixture.id === "B03-itching-negative") {
        const custom = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized",
          i18n: { course: { ...course627886, notPrefix: "no ",
            conditionFindingName: () => "reported vaginal itching" } } });
        expect(custom).toContain("only if no reported vaginal itching");
      }
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(originalRow);
    expect(fixture).toStrictEqual(original);
  });
});
