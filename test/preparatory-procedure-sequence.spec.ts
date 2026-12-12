import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("keeps cleansing and drying before the separately scheduled topical application", () => {
  const parsed = parseSig("Clean affected area and dry thoroughly; apply thin layer twice daily morning and night");
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.method?.text).toBe("Apply");
    expect(member.target?.text).toBe("affected area");
    expect(member.amounts?.length ?? 0).toBe(0);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", anchors: ["MORN", "NIGHT"] });
    expect(member.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "clean" }, args: [{ role: "site", text: "affected area" }] },
      { predicate: { lemma: "dry" }, args: [{ role: "manner", text: "thoroughly" }] }
    ]);
    expect(parsed.longText).toContain("thin layer");
  }
});
