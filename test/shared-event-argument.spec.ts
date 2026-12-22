import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";

it.each([
  ["Wash hands before and after use", "en", "before", "after", "use"],
  ["Wash hands after and before dialysis", "en", "after", "before", "dialysis"],
  ["Wash hands before and after use then rinse with water", "en", "before", "after", "use"],
  ["ล้างมือก่อนและหลังใช้ยา แล้วล้างด้วยน้ำสะอาดหลังใช้", "th", "before", "after", "ใช้ยา"]
] as const)("requires both governors of the shared activity in every full reading of %s",
  (source, locale, first, second, object) => {
    const result = parseSig(source, { locale }), r6 = structuredClone(result.fhirNext);
    for (const wire of [structuredClone(result.meta.canonical.course!), structuredClone(result.fhir),
      r6, structuredClone(toFhirR5Dosages(r6))]) {
      const course = importCanonicalCourse(wire);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const sequenced = /\bthen\b|แล้ว/u.test(source);
      expect(actions.map(action => action.predicate.lemma)).toEqual(sequenced ? ["wash", "rinse"] : ["wash"]);
      const wash = actions[0];
      expect(wash.args.find(arg => arg.role === "site")?.coding?.code).toBe("85562004");
      const activities = wash.args.filter(arg => arg.role === "activity");
      expect(activities.map(arg => arg.relation)).toEqual([first, second]);
      for (const activity of activities) expect(activity.text).toBe(object);
      if (sequenced) {
        expect(actions[1].args).toContainEqual(expect.objectContaining({
          role: "substance", relation: "with", text: locale === "th" ? "น้ำสะอาด" : "water"
        }));
        const preview = formatSig(wire, "long", { locale, realizationMode: "normalized" });
        const linked = members.some(member => member.syntax?.instructionGraph?.relations?.some(r => r.kind === "then"));
        expect(linked || /\bthen\b|แล้ว|จากนั้น/iu.test(preview)).toBe(true);
      }
      expect(members.some(member => member.amounts?.length)).toBe(false);
      expect(nextDueDosesDetailed(wire, {
        from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(course.instruction).toBe(source);
    }
  });

it("keeps a fronted pair available to the following action", () => {
  const result = parseSig("ก่อนและหลังใช้ยา ล้างมือ");
  const wash = result.meta.canonical.clauses[0].instructionGraph?.actions.find(a => a.predicate.lemma === "wash");
  expect(wash?.args.filter(a => a.conceptId === "use").map(a => a.relation)).toEqual(["before", "after"]);
});
