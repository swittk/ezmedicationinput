import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse } from "../src";
import { parseClauseSign } from "../src/parser";

const time = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
function savedViews(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("prepared material and use valence", () => {
  it.each(["Dissolve 1 tablet in water before taking", "ละลายยา 1 เม็ด ในน้ำก่อนรับประทาน"])(
    "retains the actual use daughter without scheduling a second dose in %s", source => {
      const sign = parseClauseSign(source);
      const owner = sign.synsem.valence.instructionActions![0];
      const use = sign.synsem.cont.eventSelections!.find(event => event.arguments?.[0].role === "activity")!;
      expect(use.owner).toBe(owner);
      expect(owner.args).toContain(use.arguments![0]);
      expect(owner.sourceText).toBe(source);
      for (const input of savedViews(source)) {
        const course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].schedule?.recurrence?.activityTiming).toBeUndefined();
        expect(projectCanonicalCourse(course).fhir[0].additionalInstruction?.flatMap(row =>
          row.coding?.map(value => value.code) ?? [])).toEqual(["417995008"]);
        expect(nextDueDoses(input, time)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...time, durationValue: 2, durationUnit: "d" }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
      }
    });

  it.each(["Dissolve 1 tablet in water 30 minutes before dialysis", "Dissolve 1 tablet in milk 30 minutes before dialysis"])(
    "keeps the external activity and its true offset on the schedule for %s", source => {
      for (const input of savedViews(source)) {
        const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
        expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{
          relation: "before", offset: 30, activity: { coding: { code: "108241001" } }
        }]);
        const frame = member.syntax!.instructionGraph!.actions[0];
        expect(frame.args.every(arg => !arg.text.includes("30 minutes"))).toBe(true);
        expect(nextDueDoses(input, time)).toEqual([]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("30 minutes before dialysis");
      }
    });

  it.each(["a small amount of water", "a small amount of warm water", "a little water"])(
    "keeps the quantity of %s out of the route and medication dose", medium => {
      const source = "Dissolve half a tablet in " + medium + " 30 minutes before meals";
      const sign = parseClauseSign(source);
      expect(sign.synsem.head.route).toBeUndefined();
      expect(sign.synsem.valence.instructions ?? []).toHaveLength(0);
      for (const input of savedViews(source)) {
        const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
        expect(row.route).toBeUndefined();
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
        expect(row.timing?.repeat).toMatchObject({ offset: 30, when: ["AC"] });
        expect(calculateTotalUnits({ dosage: input, ...time, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(3);
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(english.match(/water/gi)).toHaveLength(1);
        expect(english).not.toContain("nasal");
      }
    });

  it("distinguishes a material modifier from a genuine following imperative", () => {
    const sign = parseClauseSign("Dissolve 1 tablet in warm water then warm the mixture");
    const actions = sign.synsem.valence.instructionActions!;
    expect(actions.map(frame => frame.predicate.lemma)).toEqual(["dissolve", "warm"]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ text: "warm water", relation: "in" }));
    expect(actions[1].sourceText).toBe("warm the mixture");
  });
});
