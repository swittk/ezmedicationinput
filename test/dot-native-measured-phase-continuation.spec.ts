
import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("continues separately measured phases and keeps their own course and timing", () => {
  const input = "Take 2 tablets every morning for 1 week, then take 1 tablet every morning for 1 week, then take half a tablet daily for 1 week.";
  const result = parseSig(input);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const representation of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(representation))).stages;
    expect(stages).toHaveLength(3);
    const amounts: number[] = [];
    for (const [index, stage] of stages.entries()) {
      expect(stage.administrations).toHaveLength(1);
      const member = stage.administrations[0];
      expect(member.amounts?.[0]?.quantity?.unit).toBe("tab");
      amounts.push(member.amounts![0].quantity!.value!);
      const recurrence = member.schedule?.recurrence;
      expect(recurrence?.courseLength?.value).toBe(1);
      if (index < 2) expect(recurrence?.anchors).toEqual(["MORN"]);
      else expect(recurrence?.anchors).toBeUndefined();
    }
    expect(amounts).toEqual([2, 1, 0.5]);
  }
});
