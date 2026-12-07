import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("intrinsic communication recipient valence", () => {
  it("keeps unclassified recipient wording under its declared communication head", () => {
    const source = "Call the prescribing team";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.lemma).toBe("call");
      const recipient = actions[0].args.find(argument => argument.role === AdviceArgumentRole.Object)!;
      expect(recipient.text).toContain("prescribing team");
      expect(recipient.conceptId).toBeUndefined(); expect(recipient.quantity).toBeUndefined();
      expect(source.slice(recipient.span!.start, recipient.span!.end)).toBe(recipient.text);
      expect(members.every(member => !member.amounts?.length)).toBe(true);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("prescribing team");
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("retains a complete configured coordinated recipient as one Object", () => {
    const source = "Contact clinic and pharmacy";
    const options = { instructionConceptMap: {
      "clinic and pharmacy": { code: "clinic-recipients", role: AdviceArgumentRole.Object,
        display: "clinic and pharmacy", i18n: { en: "clinic and pharmacy", th: "คลินิกและห้องยา" } }
    } };
    const optionsBefore = structuredClone(options), parsed = parseSig(source, options), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toHaveLength(1); expect(actions[0].predicate.lemma).toBe("contact");
      expect(actions[0].args).toHaveLength(1);
      expect(actions[0].args[0]).toMatchObject({ role: AdviceArgumentRole.Object,
        conceptId: "clinic-recipients", text: "clinic and pharmacy" });
      expect(source.slice(actions[0].args[0].span!.start, actions[0].args[0].span!.end)).toBe("clinic and pharmacy");
      expect(members.every(member => !member.amounts?.length)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("clinic and pharmacy");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("คลินิกและห้องยา");
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(optionsBefore); expect(parsed).toStrictEqual(saved);
  });
});
