import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";

it("retains independent recurrence and a conjoined Activity choice on one primary Action", () => {
  const parsed = parseSig("reapply every 2 hours and after swimming or sweating", undefined);
  for (const input of [
    parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))
  ]) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
    const graph = members[0].syntax?.instructionGraph;
    expect(graph?.primaryOwnership?.administrationActionIndex).toBe(0);
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0].predicate.lemma).toBe("reapply");
    expect(graph?.actions[0].args[0]).toMatchObject({ role: "activity", relation: "after" });
    expect(graph?.connectorSpans).toEqual([expect.objectContaining({
      coordination: "conjunction", cadenceActivityArgumentIndex: 0
    })]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("every 2 hours and after swimming or sweating");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ทุก 2 ชั่วโมง และหลังว่ายน้ำหรือเหงื่อออก");
    expect(JSON.stringify(input)).toBe(before);
  }
});
