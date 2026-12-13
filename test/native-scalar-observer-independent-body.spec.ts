import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const body = "instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00 " +
  "and instill 3 drops in both eyes at 08:00 or instill 4 drops in both eyes at 09:00 " +
  "and instill 1 drop in both eyes at 10:00 or instill 2 drops in both eyes at 11:00";

function worlds(course: NonNullable<ReturnType<typeof parseSig>["meta"]["canonical"]["course"]>): string[] {
  type Condition = [string, string];
  const groups = new Map<string, Set<string>>();
  const nodes: Array<{ clock: string; conditions: Condition[] }> = [];
  for (const stage of course.stages) for (const administration of stage.administrations) {
    const conditions: Condition[] = [];
    for (let choice = administration.choice; choice; choice = choice.nested) {
      let branches = groups.get(choice.groupId);
      if (!branches) groups.set(choice.groupId, branches = new Set());
      branches.add(choice.branchId);
      conditions.push([choice.groupId, choice.branchId]);
    }
    for (const clock of administration.schedule?.recurrence?.clocks ?? []) nodes.push({ clock, conditions });
  }
  const dimensions = Array.from(groups), selected = new Map<string, string>();
  const observed = new Set<string>();
  const collect = (index: number) => {
    if (index < dimensions.length) {
      const [group, branches] = dimensions[index];
      for (const branch of branches) {
        selected.set(group, branch);
        collect(index + 1);
      }
      return;
    }
    const clocks = new Set<string>();
    for (const node of nodes) {
      let allowed = true;
      for (const [group, branch] of node.conditions) if (selected.get(group) !== branch) {
        allowed = false;
        break;
      }
      if (allowed) clocks.add(node.clock);
    }
    if (clocks.size) observed.add(Array.from(clocks).sort().join("+"));
  };
  collect(0);
  return Array.from(observed).sort();
}

describe("an independent scalar observer preserves the ranked medication choices", () => {
  it("varies the hold clock without changing which authored doses can be chosen together", () => {
    const bare = parseSig(body + ".", { locale: "en" }).meta.canonical.course!;
    const expected = worlds(bare);
    expect(expected).toContain("11:00:00");
    expect(expected.some(row => row.includes("11:00:00") && row.includes("+"))).toBe(false);
    for (const clock of ["07:00", "10:00", "11:00", "23:59"]) {
      const result = parseSig(body + "; if eye pain, then omit the dose at " + clock + ".", { locale: "en" });
      const plan = result.meta.canonical.course!;
      expect(worlds(plan)).toEqual(expected);
      expect(worlds(importCanonicalCourse(toFhirR5Dosages(result.fhir, result.course)))).toEqual(expected);
      expect(worlds(importCanonicalCourse(result.fhirNext))).toEqual(expected);
      const held = plan.stages.flatMap(stage => stage.administrations
        .filter(row => row.predicate).flatMap(row => row.schedule?.recurrence?.clocks ?? []));
      if (clock === "23:59") {
        expect(held).toEqual([]);
        expect(result.warnings.some(warning => warning.includes("Unresolved medication-condition target"))).toBe(true);
      } else expect(held).toEqual([clock + ":00"]);
    }
  });
});


it("does not regroup the last OR when a longer program has an independent hold", () => {
  for (const count of [8, 12]) {
    let source = "";
    for (let i = 0; i < count; i++) {
      const dose = 1 + i % 4;
      const clock = String(6 + i).padStart(2, "0") + ":00";
      if (i) source += i % 2 ? " or " : " and ";
      source += "instill " + dose + (dose === 1 ? " drop" : " drops") + " in both eyes at " + clock;
    }
    const bare = worlds(parseSig(source + ".", { locale: "en" }).meta.canonical.course!);
    const finalClock = String(5 + count).padStart(2, "0") + ":00:00";
    expect(bare).toContain(finalClock);
    for (const clock of ["09:00", "23:59"]) {
      const result = parseSig(source + "; if eye pain, then omit the dose at " + clock + ".", { locale: "en" });
      expect(worlds(result.meta.canonical.course!)).toEqual(bare);
      expect(worlds(importCanonicalCourse(toFhirR5Dosages(result.fhir, result.course)))).toEqual(bare);
      expect(worlds(importCanonicalCourse(result.fhirNext))).toEqual(bare);
      const held = result.meta.canonical.course!.stages.flatMap(stage => stage.administrations
        .filter(row => row.predicate).flatMap(row => row.schedule?.recurrence?.clocks ?? []));
      expect(held).toEqual(clock === "23:59" ? [] : ["09:00:00"]);
      expect(result.warnings.some(warning => warning.includes("Unresolved medication-condition target")))
        .toBe(clock === "23:59");
    }
  }
});
