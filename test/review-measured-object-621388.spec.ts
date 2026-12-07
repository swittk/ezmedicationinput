import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };

// Imported unchanged clinical contract from 032 review-wording-time-621388.spec.ts.
describe("FULL621388 measured Time and selected wording precedence", () => {
  it("keeps a complete configured Object ahead of a measured nominal decomposition", () => {
    const source = "Apply the gel to the gums, then rinse 10 mL of water";
    const options = { instructionConceptMap: {
      "10 mL of water": { code: "clinic-water-rinse", role: AdviceArgumentRole.Object, display: "10 mL of water",
        i18n: { en: "10 mL of water", th: "น้ำที่คลินิกจัดให้" } }
    } };
    const optionsBefore = structuredClone(options), parsed = parseSig(source, options), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      const rinse = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "rinse")!;
      expect(rinse.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: "clinic-water-rinse", text: "10 mL of water"
      }));
      expect(rinse.args.some(arg => arg.role === AdviceArgumentRole.Substance)).toBe(false);
      expect(rinse.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }));
      expect(member.amounts).toBeUndefined();
      expect(rinse.sourceText).toBe("rinse 10 mL of water");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("น้ำที่คลินิกจัดให้");
      const rinseText = formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
        .split(/[.;\n]/u).find(direction => direction.includes("น้ำที่คลินิกจัดให้"));
      expect(rinseText).toBeDefined();
      expect(rinseText?.match(/(?<![\d.])10\s*มิลลิลิตร/gu) ?? []).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(optionsBefore); expect(parsed).toStrictEqual(saved);
  });
});
