import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("selected anatomical recipient incidence", () => {
  it("keeps each independently timed Amount when one guard refines the named target", () => {
    const amounts = [1, 2, 3, 4, 5, 6];
    const clocks = ["06:00", "08:00", "10:00", "12:00", "14:00", "16:00"];
    const source = amounts.map((amount, i) =>
      `instill ${amount} ${amount === 1 ? "drop" : "drops"} in both eyes at ${clocks[i]}`).join(" and ") +
      "; if eye pain, omit the right eye.";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(parsed.warnings).toEqual([]);
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      expect(model.instruction).toBe(source);
      const administrations = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (rows, stage) => rows.concat(stage.administrations), []);
      expect(administrations).toHaveLength(clocks.length * 2);
      for (let i = 0; i < clocks.length; i++) {
        const [left, right] = administrations.slice(i * 2, i * 2 + 2);
        expect(left.target?.coding?.[0].code).toBe("1290031003");
        expect(right.target?.coding?.[0].code).toBe("1290032005");
        expect(left.predicate).toBeUndefined();
        expect(right.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain", expected: true } });
        for (const member of [left, right]) {
          expect(member.amounts[0].quantity).toMatchObject({ value: amounts[i], unit: "drop" });
          expect(member.schedule?.recurrence?.clocks).toEqual([clocks[i] + ":00"]);
        }
      }
    }
  });
  it("does not distribute a time-qualified restriction to other selected targets", () => {
    const source = "Instill 1 drop in both eyes at 06:00 and instill 2 drops in both eyes at 08:00 " +
      "and instill 3 drops in both eyes at 10:00; if eye pain, omit the right eye at 08:00.";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const guarded = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (rows, stage) => rows.concat(stage.administrations.filter(member => !!member.predicate)), []);
      expect(guarded).toHaveLength(1);
      expect(guarded[0].target?.coding?.[0].code).toBe("1290032005");
      expect(guarded[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(guarded[0].amounts[0].quantity).toMatchObject({ value: 2, unit: "drop" });
    }
  });

  it("keeps both target views inside each authored alternative", () => {
    const source = "Instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 08:00 " +
      "or instill 3 drops in both eyes at 10:00 or instill 4 drops in both eyes at 12:00; " +
      "if eye pain, omit the right eye.";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const branches = new Map<string, Set<string>>();
      const group = new Set<string>();
      for (const stage of model.stages) for (const member of stage.administrations) {
        const choice = member.choice!, target = member.target!.coding![0].code!;
        expect(choice?.groupId).toBeTruthy();
        expect(choice.nested).toBeUndefined();
        group.add(choice.groupId);
        const sites = branches.get(choice.branchId) ?? new Set<string>();
        sites.add(target);
        branches.set(choice.branchId, sites);
        expect(!!member.predicate).toBe(target === "1290032005");
      }
      expect(group.size).toBe(1);
      expect(branches.size).toBe(4);
      for (const sites of branches.values()) expect(sites).toEqual(new Set(["1290031003", "1290032005"]));
    }
  });

  it("retains the nested authored choice when a terminal guard splits each recipient", () => {
    const source = "Instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 08:00 " +
      "and instill 3 drops in both eyes at 10:00 or instill 4 drops in both eyes at 12:00; " +
      "if eye pain, omit the right eye.";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (all, stage) => all.concat(stage.administrations), []);
      expect(rows).toHaveLength(8);
      const [first, second, third, fourth] = [1, 2, 3, 4].map(amount => {
        const views = rows.filter(row => row.amounts[0].quantity.value === amount);
        expect(views).toHaveLength(2);
        expect(views[0].choice).toEqual(views[1].choice);
        expect(views.filter(row => !!row.predicate).map(row => row.target?.coding?.[0].code)).toEqual(["1290032005"]);
        return views[0].choice!;
      });
      expect(second.groupId).toBe(first.groupId);
      expect(third.groupId).toBe(first.groupId);
      expect(fourth.groupId).toBe(first.groupId);
      expect(second.branchId).toBe(first.branchId);
      expect(third.branchId).toBe(first.branchId);
      expect(fourth.branchId).not.toBe(first.branchId);
      expect(first.nested?.groupId).toBe(second.nested?.groupId);
      expect(first.nested?.branchId).not.toBe(second.nested?.branchId);
      expect(third.nested).toBeUndefined();
      expect(fourth.nested).toBeUndefined();
    }
  });

});
