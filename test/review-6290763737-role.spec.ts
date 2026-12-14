import { describe, expect, it } from "vitest";
import * as Release627484 from "../src";
type Release627484Fixture = {
  id: string; finding: string; kind: string;
  r6?: Release627484.FhirR6DosageInstruction; r5?: Release627484.FhirDosage;
  condition?: Parameters<typeof Release627484.setDosageCondition>[1];
  options: Release627484.FormatOptions; callbackDefaults?: boolean;
  expected: { contains: string[]; absent?: string[]; once?: string[]; quantities?: number[];
    roleWording?: string[]; ordinaryQuery?: boolean; noAmounts?: boolean; audit?: boolean };
};
const release627484Clinical: Release627484Fixture[] = JSON.parse("[{\"id\":\"I02-companion-only-loading-role\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"},\"type\":{\"id\":\"loading-role\",\"_text\":{\"id\":\"loading-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"}]}]},\"extension\":[{\"url\":\"urn:clinic:role-source\",\"valueString\":\"retain loading qualifier\"}]}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"2\"],\"absent\":[\"undefined\"],\"quantities\":[2],\"roleWording\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"],\"ordinaryQuery\":true},\"callbackDefaults\":true},{\"id\":\"I02-ordered-role-control\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"},\"type\":{\"id\":\"loading-role\",\"_text\":{\"id\":\"loading-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"}]}]},\"extension\":[{\"url\":\"urn:clinic:role-source\",\"valueString\":\"retain loading qualifier\"}],\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered\"}]}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"2\"],\"quantities\":[2],\"roleWording\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"],\"ordinaryQuery\":true}},{\"id\":\"I02-calculated-role-control\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"},\"type\":{\"id\":\"loading-role\",\"_text\":{\"id\":\"loading-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"}]}]},\"extension\":[{\"url\":\"urn:clinic:role-source\",\"valueString\":\"retain loading qualifier\"}],\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"calculated\",\"display\":\"Calculated\"}]}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"2\"],\"quantities\":[2],\"roleWording\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"]}},{\"id\":\"I02-multiple-labelled-amounts-control\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"type\":{\"id\":\"loading-role\",\"_text\":{\"id\":\"loading-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"}]}]},\"extension\":[{\"url\":\"urn:clinic:role-source\",\"valueString\":\"retain loading qualifier\"}]},\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"}},{\"type\":{\"text\":\"Maintenance amount\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ขนาดยาต่อเนื่อง\"}]}]}},\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"ขนาดยาต่อเนื่อง\",\"2\",\"1\"],\"quantities\":[2,1],\"roleWording\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"ขนาดยาต่อเนื่อง\"]}},{\"id\":\"I02-no-applicable-role-translation-control\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"ja\"},{\"url\":\"content\",\"valueString\":\"初回量のみ\"}]}]}}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"2\",\"初回量のみ\"],\"once\":[\"初回量のみ\"],\"quantities\":[2],\"ordinaryQuery\":true}}]");
const release627484Query = {"orderedAt":"2027-01-01T00:00:00Z","from":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":2} as const;
function release627484Views(fixture: Release627484Fixture) {
  if (fixture.r6) {
    const source = structuredClone(fixture.r6);
    const original = structuredClone(source);
    const values = [
      { form: "native", input: Release627484.importCanonicalCourse(source) },
      { form: "R5", input: structuredClone(Release627484.toFhirR5Dosages(source)) },
      { form: "R6", input: structuredClone(source) }
    ];
    expect(source).toStrictEqual(original);
    return values;
  }
  const row = structuredClone(fixture.r5!);
  if (fixture.condition) Release627484.setDosageCondition(row, structuredClone(fixture.condition));
  const original = structuredClone(row);
  const course = Release627484.importCanonicalCourse([row]);
  const projected = Release627484.projectCanonicalCourse(course);
  expect(row).toStrictEqual(original);
  return [
    { form: "native", input: course },
    { form: "R5", input: structuredClone(projected.fhir) },
    { form: "R6", input: structuredClone(projected.fhirNext) }
  ];
}
describe("FULL6274849664 Release selected role safety boundary and locale", () => {
  for (const fixture of release627484Clinical) it(fixture.id, () => {
    const originalFixture = structuredClone(fixture);
    for (const { input } of release627484Views(fixture)) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const course = Release627484.importCanonicalCourse(input);
      const savedCourse = structuredClone(course);
      const texts = {
        short: Release627484.formatSig(input, "short", options),
        long: Release627484.formatSig(input, "long", options)
      };
      // The compact dose/clock preview does not render additional instructions.
      if (fixture.kind === "temporal-label") {
        expect(texts.short).toContain("1");
        expect(texts.short).toContain("08:00");
      }
      for (const text of fixture.kind === "temporal-label" ? [texts.long] : [texts.short, texts.long]) {
        if (fixture.id === "B08-whole-translation")
          expect(text).not.toContain("หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป");
        for (const part of fixture.expected.contains) expect(text).toContain(part);
        for (const part of fixture.expected.absent ?? []) expect(text).not.toContain(part);
        for (const part of fixture.expected.once ?? []) expect(text.split(part).length - 1).toBe(1);
        if (fixture.id === "B07-later-translation-source-order" || fixture.id === "B07-later-translation-reversed") {
          expect(text).toMatch(/(?:หลังการถอดสายสวน\s*(?<![\d.])2\s*ชั่วโมง|(?<![\d.])2\s*ชั่วโมง\s*หลังการถอดสายสวน)/u);
        }
        if (fixture.kind === "role" && fixture.expected.quantities?.length === 1) {
          // A primary dose owns its adjacent qualifier. A labelled dose carries the role in its label.
          expect(text.match(/เม็ด/gu)).toHaveLength(1);
          if (fixture.id === "I02-no-applicable-role-translation-control") {
            // Retain the sole supplied role when its target translation is absent.
            expect(text).toMatch(/^(?:รับประทานครั้งละ\s*)?2\s*เม็ด\s+วันละครั้ง\s+(?:เวลา\s+)?08:00;\s*初回量のみ\.?$/u);
            expect(Release627484.hasUntranslatedText(input, "th")).toBe(true);
          } else expect(text).toMatch(fixture.id === "I02-calculated-role-control"
            ? /(?:^|;\s*)ขนาดยา\s*\(ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\):\s*(?:ครั้งละ\s*)?2\s*เม็ด\.?$/u
            : /^(?:รับประทานครั้งละ\s*)?2\s*เม็ด\s+วันละครั้ง\s+(?:เวลา\s+)?08:00;\s*ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\.?$/u);
        }
        if (fixture.id === "I02-multiple-labelled-amounts-control") {
          const doses = text.split(";").filter(part => part.includes("เม็ด")).map(part => part.trim());
          expect(doses).toHaveLength(2);
          expect(doses).toEqual(expect.arrayContaining([
            expect.stringMatching(/^ขนาดยา\s*\(ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\):\s*(?:ครั้งละ\s*)?2\s*เม็ด$/u),
            expect.stringMatching(/^ขนาดยา\s*\(ขนาดยาต่อเนื่อง\):\s*(?:ครั้งละ\s*)?1\s*เม็ด$/u)
          ]));
        }
      }
      const projected = Release627484.projectCanonicalCourse(course);
      if (fixture.kind === "role") {
        const amounts = course.stages[0].administrations[0].amounts!;
        expect(amounts.map(amount => amount.quantity?.value)).toStrictEqual(fixture.expected.quantities);
        expect(amounts.map(amount => amount.role)).toStrictEqual(
          fixture.r6!.step![0].component[0].doseAndRate!.map(amount => amount.type));
        expect(projected.fhirNext.step![0].component[0].doseAndRate!.map(amount => amount.type))
          .toStrictEqual(fixture.r6!.step![0].component[0].doseAndRate!.map(amount => amount.type));
      } else if (fixture.kind === "safety") {
        expect(projected.fhirNext.safety).toStrictEqual(fixture.r6!.safety);
        expect(Object.prototype.hasOwnProperty.call(projected.fhirNext.safety!, "ifExceeded"))
          .toBe(Object.prototype.hasOwnProperty.call(fixture.r6!.safety!, "ifExceeded"));
        expect(projected.fhirNext.safety!._ifExceeded).toStrictEqual(fixture.r6!.safety!._ifExceeded);
        for (const stage of course.stages) for (const member of stage.administrations)
          expect(member.amounts?.length ?? 0).toBe(0);
      } else if (fixture.kind === "boundary") {
        expect(projected.fhirNext.step![0].start).toStrictEqual(fixture.r6!.step![0].start);
        expect(() => Release627484.nextDueDoses(input, release627484Query)).toThrow();
      } else if (fixture.kind === "temporal-label") {
        expect(projected.fhirNext.step![0].component[0].additionalInstruction)
          .toStrictEqual(fixture.r6!.step![0].component[0].additionalInstruction);
      } else if (fixture.kind === "condition-locale") {
        if (fixture.id === "B09-independent-advice") {
          expect(texts.long).toContain("clinic-selected light-headedness");
          expect(texts.long).toMatch(/use the blue bottle/iu);
        }
        expect(Release627484.getDosageCondition(projected.fhir[0])).toMatchObject(fixture.condition!);
        expect(Release627484.nextDueDoses(input, {
          ...release627484Query, evaluateCondition: () => false
        })).toStrictEqual([]);
      }
      if (fixture.expected.audit !== undefined)
        expect(Release627484.hasUntranslatedText(input, options.i18n?.locale ?? options.locale ?? "en"))
          .toBe(fixture.expected.audit);
      if (fixture.expected.ordinaryQuery) {
        expect(Release627484.nextDueDoses(input, release627484Query)).toStrictEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(Release627484.nextDueDosesDetailed(input, release627484Query).map(value => value.time))
          .toStrictEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        const amount = fixture.expected.quantities?.[0] ?? 1;
        expect(Release627484.calculateTotalUnits({
          dosage: input, ...release627484Query, durationValue: 2, durationUnit: Release627484.FhirPeriodUnit.Day
        }).totalUnits).toBe(2 * amount);
      }
      if (fixture.callbackDefaults) for (const style of ["short", "long"] as const)
        for (const returned of ["", "Clinic-selected complete instruction."]) {
          let calls = 0;
          const callback =
            function(this: unknown, context: Parameters<NonNullable<NonNullable<Release627484.FormatOptions["i18n"]>["formatShort" | "formatLong"]>>[0]) {
              calls++;
              expect(arguments.length).toBe(1);
              expect(this).toEqual(expect.objectContaining({
                [style === "short" ? "formatShort" : "formatLong"]: callback
              }));
              expect(context.style).toBe(style);
              expect(context.realizationMode).toBe(options.realizationMode);
              expect(context.defaultText).toBe(texts[style]);
              const clause = context.clause, beforeClause = structuredClone(clause);
              for (const target of ["short", "long", "short", "long"] as const)
                expect(context.formatDefault(target)).toBe(texts[target]);
              expect(context.clause).toBe(clause);
              expect(clause).toStrictEqual(beforeClause);
              return returned;
            };
          const custom: Release627484.FormatOptions = {
            ...options, i18n: { ...options.i18n, ...(style === "short" ? { formatShort: callback } : { formatLong: callback }) }
          };
          const savedOptions = { ...custom, i18n: { ...custom.i18n } };
          expect(Release627484.formatSig(input, style, custom)).toBe(returned);
          expect(calls).toBe(1);
          expect(custom).toStrictEqual(savedOptions);
        }
      expect(options).toStrictEqual(fixture.options);
      expect(course).toStrictEqual(savedCourse);
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(originalFixture);
  });
});
