import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const body = "Instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00 " +
  "and instill 3 drops in both eyes at 08:00 or instill 4 drops in both eyes at 09:00";

describe("signed local consequents in an authored choice", () => {
  it.each(["07:00", "09:00", "10:00"])("keeps the predicate on only the %s right-eye position", clock => {
    const source = body + "; if eye pain, then omit the right eye at " + clock + ".";
    const parsed = parseSig(source, { locale: "en" });
    const unmarked = parseSig(source.replace(", then", ","), { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    const executable = clock !== "10:00";
    expect(parsed.warnings.some(warning => warning.includes("Unresolved medication-condition target"))).toBe(!executable);
    const projection = (plan: NonNullable<typeof parsed.meta.canonical.course>) =>
      plan.stages.flatMap(stage => stage.administrations.map(row => {
        const choices = [];
        for (let choice = row.choice; choice; choice = choice.nested)
          choices.push([choice.groupId, choice.branchId, choice.selectionBehavior ?? "exactly-one"]);
        return [row.schedule?.recurrence?.clocks, row.amounts[0].quantity.value, row.target?.coding?.[0].code,
          choices, row.predicate];
      }));
    const course = parsed.meta.canonical.course!;
    expect(projection(course)).toEqual(projection(unmarked.meta.canonical.course!));
    for (const view of [course, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = view.stages.flatMap(stage => stage.administrations);
      const held = rows.filter(row => row.predicate);
      expect(held).toHaveLength(executable ? 1 : 0);
      if (executable) {
        expect(held[0].schedule?.recurrence?.clocks).toEqual([clock + ":00"]);
        expect(held[0].target?.coding?.[0].code).toBe("1290032005");
        expect(held[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
      }
    }
  });
  it("does not consume an independent sequence connector", () => {
    const result = parseSig(body + "; then instill 1 drop in the right eye at 10:00.", { locale: "en" });
    expect(result.meta.leftoverText).toBeFalsy();
    const rows = result.meta.canonical.course?.stages.flatMap(stage => stage.administrations);
    const final = rows?.[rows.length - 1];
    expect(final?.schedule?.recurrence?.clocks).toEqual(["10:00:00"]);
    expect(final?.target?.coding?.[0].code).toBe("1290032005");
    expect(final?.amounts[0].quantity.value).toBe(1);
    expect(final?.predicate).toBeUndefined();
  });
});
