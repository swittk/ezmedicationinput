import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";

const dose = "Instill 1 drop in each eye every evening.";
const warning = "Do not rub the eye or touch the tip or wash the face.";

function views(source: string) {
  const value = parseSig(source, { locale: "en" });
  return [value.meta.canonical.course!, value.fhir, value.fhirNext].map(input => {
    const wire = JSON.parse(JSON.stringify(input));
    const course = importCanonicalCourse(wire);
    const members: typeof course.stages[number]["administrations"][number][] = [];
    for (const stage of course.stages) members.push(...stage.administrations);
    return {
      members,
      wire,
      label: formatSig(wire, "long", { locale: "en", realizationMode: "normalized" })
    };
  });
}

describe("scope of a coordinated prohibition within a regimen", () => {
  it("keeps the same directive on each argument-bearing action", () => {
    for (const { members, label, wire } of views(dose + " " + warning)) {
      expect(members).toHaveLength(1);
      expect(members[0].choice).toBeUndefined();
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rub", "negate"], ["touch", "negate"], ["wash", "negate"]
      ]);
      expect(label).toContain("do not wash the face");
      expect(nextDueDoses(wire, { orderedAt: "2026-01-02T00:00:00Z", from: "2026-01-02T00:00:00Z",
        timeZone: "UTC", limit: 1 })).toEqual(["2026-01-02T19:00:00+00:00"]);
    }
  });

  it("keeps both actual alternatives when the warning follows a choice", () => {
    const source = "Instill 1 drop in each eye in the morning or 2 drops at bedtime. " + warning;
    for (const { members } of views(source)) {
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members[0].choice?.groupId).toBeTruthy();
      expect(members[1].choice?.groupId).toBe(members[0].choice!.groupId);
      expect(members[1].choice?.branchId).not.toBe(members[0].choice!.branchId);
      for (const member of members)
        expect(member.syntax!.instructionGraph!.actions.map(a => a.polarity)).toEqual(["negate", "negate", "negate"]);
    }
  });

  it.each([
    ["Instill 2 drops in the left eye in the morning.", 2, "drop"],
    ["Take 1 tablet by mouth daily.", 1, "tab"]
  ] as const)("keeps the next administration outside the warning in %s", (next, quantity, unit) => {
    for (const { members } of views([dose, warning, next].join(" "))) {
      expect(members).toHaveLength(2);
      expect(members.every(m => !m.choice)).toBe(true);
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: quantity, unit });
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["rub", "touch", "wash"]);
      expect(actions.every(a => a.polarity === "negate")).toBe(true);
    }
  });

  it("keeps an independently guarded follow-up affirmative", () => {
    const source = dose + " Do not rub the eye or touch the tip or if irritation occurs wash the face.";
    for (const { members } of views(source)) {
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["rub", "touch", "wash"]);
      expect(actions[2].polarity).not.toBe("negate");
    }
  });
});
