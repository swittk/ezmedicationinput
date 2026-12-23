import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse } from "../src";

const doses = (sig: string) => {
  const result = parseSig(sig);
  const course = importCanonicalCourse(result.meta.canonical.course ?? result.fhir);
  return { result, doses: course.stages.flatMap(stage => stage.administrations)
    .map(administration => administration.amounts?.[0]?.quantity?.value) };
};

describe("prohibition with an opaque coordinated predicate after a comma", () => {
  it.each([
    "1 tab bid, avoid driving or operating machinery",
    "1 tab bid, avoid driving and operating heavy machinery",
    "1 tablet hs, avoid driving or operating heavy machinery",
    "Take 1 tab bid, do not drive or operate heavy machinery",
    "กินครั้งละ 1 เม็ด วันละ 2 ครั้ง, ห้ามขับรถหรือทำงานกับเครื่องจักร"
  ])("keeps the dose in %s", sig => {
    const parsed = doses(sig);
    expect(parsed.doses).toEqual([1]);
    expect(parsed.result.meta.leftoverText ?? "").toBe("");
  });

  it("words an avoided gerund as avoidance", () => {
    const { result } = doses("1 tab bid, avoid driving or operating machinery");
    expect(result.longText).toBe("Use 1 tablet twice daily. Avoid driving. Avoid operating machinery.");
  });
});
