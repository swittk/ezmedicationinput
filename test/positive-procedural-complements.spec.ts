import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, projectCanonicalCourse
} from "../src/index";

describe("selected positive procedural complements", () => {
  it("retains a selected adjustment reason beside its independent medication quantity and cadence", () => {
    const source = "adjust according to headache 2 tabs bid";
    const parsed = parseSig(source, { context: { dosageForm: "tab" } }), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].asNeededFor?.[0].coding?.[0].code).toBe("25064002");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("2 tablets twice daily");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ปวดศีรษะ");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains Repeat's governed Object without inferring an anatomical target or medication schedule", () => {
    const source = "Repeat in the other eye.";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule).toBeUndefined();
      expect(members[0].target).toBeUndefined();
      const frame = members[0].syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "repeat");
      expect(frame?.relation).toBe(AdviceRelation.In);
      expect(frame?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Object, relation: AdviceRelation.In, text: "the other eye"
      }));
      expect(frame?.args.some(argument => argument.role === AdviceArgumentRole.Site ||
        argument.coding?.code || argument.codings?.length)).toBe(false);
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(source);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
