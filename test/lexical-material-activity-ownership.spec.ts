import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function readMembers(input: Parameters<typeof importCanonicalCourse>[0]) {
  const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
  const members: typeof stages[number]["administrations"] = [];
  for (const stage of stages) for (const member of stage.administrations) members.push(member);
  return members;
}

const english = "Mix with a small amount of water before use";
const thai = "ผสมน้ำเล็กน้อยก่อนทา";
it.each([[english, thai, ["use", "application"]], [thai, english, ["application", "use"]]] as const)(
  "retains both qualitative materials with their distinct local activities: %s. %s", (first, second, activities) => {
    const p = parseSig(first + ". " + second + ".");
    expect(p.meta.leftoverText).toBeFalsy();
    for (const current of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const members = readMembers(current);
      expect(members).toHaveLength(2);
      for (let i = 0; i < members.length; i++) {
        const m = members[i], actions = m.syntax!.instructionGraph!.actions;
        expect(m.amounts ?? []).toHaveLength(0);
        expect(m.schedule).toBeUndefined();
        expect(actions).toHaveLength(1);
        expect(actions[0].args.map(arg => arg.conceptId)).toEqual(["water", "small_amount", activities[i]]);
        expect(actions[0].args[2].relation).toBe("before");
      }
    }
  });

it("leaves the measured independent application out of the material qualifier", () => {
  const p = parseSig("Mix with a small amount of water; apply 1 g at bedtime.");
  for (const current of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const members = readMembers(current);
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(m.schedule?.recurrence?.anchors).toEqual(["HS"]);
    const mix = m.syntax!.instructionGraph!.actions.find(action => action.predicate.lemma === "mix");
    expect(mix?.args.map(arg => arg.conceptId)).toEqual(["water", "small_amount"]);
  }
});
