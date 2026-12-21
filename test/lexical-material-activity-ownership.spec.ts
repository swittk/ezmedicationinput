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

const halfTablet = "Dissolve half a tablet in a small amount of warm water before use";
const packet = "Mix one packet with a small amount of water before use";
it.each([[halfTablet, packet], [packet, halfTablet]])(
  "keeps the dose, preparation quantity and separate local uses in their source order: %s. %s", (first, second) => {
    const p = parseSig(first + ". " + second + ".");
    expect(p.meta.leftoverText).toBeFalsy();
    for (const current of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const members = readMembers(current);
      expect(members).toHaveLength(2);
      for (let i = 0; i < members.length; i++) {
        const m = members[i], tablet = (i ? second : first) === halfTablet;
        const actions = m.syntax!.instructionGraph!.actions;
        expect(actions).toHaveLength(1);
        expect(actions[0].predicate.lemma).toBe(tablet ? "dissolve" : "mix");
        expect(actions[0].args[0].text).toBe(tablet ? "half a tablet" : "one packet");
        expect(actions[0].args[1].text).toBe(tablet ? "warm water" : "water");
        expect(actions[0].args[2].conceptId).toBe("small_amount");
        expect(actions[0].args[actions[0].args.length - 1]).toMatchObject({ role: "activity", relation: "before", conceptId: "use" });
        if (tablet) expect(m.amounts?.[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
        else expect(m.amounts ?? []).toHaveLength(0);
        expect(m.schedule).toBeUndefined();
      }
    }
  });

it("keeps a following measured bedtime application independent of the preceding packet and its use", () => {
  const p = parseSig(packet + ". Apply 1 g at bedtime.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const current of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const members = readMembers(current);
    expect(members).toHaveLength(2);
    expect(members[0].amounts ?? []).toHaveLength(0);
    expect(members[0].schedule).toBeUndefined();
    expect(members[0].syntax!.instructionGraph!.actions[0].args[3]).toMatchObject({ role: "activity", relation: "before", conceptId: "use" });
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(members[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
});
