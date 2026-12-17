import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("retains the original amounts and recipients when independently located phases close", () => {
  const parsed = parseSig("1 drop OD QID x4wk then 2 drops OD BID x1wk; 3 drops OS QID then 3 drops OS BID");
  expect(parsed.meta.leftoverText).toBeUndefined();
  const exactWires = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
  for (const order of exactWires) {
    const members = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => [member.amounts?.[0]?.quantity?.value,
      member.target?.coding?.[0]?.code, member.schedule?.recurrence?.frequency])).toEqual([
      [1, "1290032005", 4], [2, "1290032005", 2], [3, "1290031003", 4], [3, "1290031003", 2]
    ]);
    expect(members[0].phaseEnd?.displacement?.value).toBe(28);
    expect(members[1].phaseOrigin?.value).toBe(28);
    // No duration was written for the left eye's first phase.
    expect(members[3].phaseStart?.anchor).toBe("unresolved");
  }
});
