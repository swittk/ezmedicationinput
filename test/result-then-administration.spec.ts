import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps the later authored tablet dose separate from a patch instruction", () => {
  const parsed = parseSig("Leave the patch in place for 10 minutes; place 1 tablet under the tongue");
  for (const form of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)]) {
    const values: Array<[number | undefined, string | undefined]> = [];
    for (const stage of importCanonicalCourse(form).stages)
      for (const member of stage.administrations)
        for (const amount of member.amounts ?? []) values.push([amount.quantity?.value, amount.quantity?.unit]);
    expect(values).toEqual([[1, "tab"]]);
  }
});
