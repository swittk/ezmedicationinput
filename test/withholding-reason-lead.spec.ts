import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse } from "../src";

const parsed = (sig: string) => {
  const result = parseSig(sig);
  const course = importCanonicalCourse(result.meta.canonical.course ?? result.fhir);
  return { result, doses: course.stages.flatMap(stage => stage.administrations)
    .map(administration => administration.amounts?.[0]?.quantity?.value) };
};

describe("'hold for <finding>' states when to withhold", () => {
  it.each([
    "1 tab daily. Hold for SBP < 100",
    "1 tab daily, hold for SBP < 100",
    "1 tab daily hold for SBP less than 100",
    "Take 1 tablet daily. Hold for SBP < 100",
    "1 tab bid. Hold for HR < 60",
    "1 tab daily. Hold for drowsiness"
  ])("keeps the dose and the reason in %s", sig => {
    const { result, doses } = parsed(sig);
    expect(doses).toEqual([1]);
    expect(result.meta.leftoverText ?? "").toBe("");
  });

  it("binds the same negated measurement as 'hold if'", () => {
    const adjunct = (sig: string) => parseSig(sig).meta.canonical.clauses[0]?.clinicalAdjuncts;
    expect(adjunct("1 tab daily. Hold for SBP < 100")?.condition)
      .toEqual(adjunct("1 tab daily. Hold if SBP < 100")?.condition);
    expect(adjunct("1 tab daily. Hold for SBP < 100")?.condition).toMatchObject({ kind: "not" });
  });

  it.each([
    "1 tab daily. Hold for 2 days",
    "1 tab daily. Hold for 30 minutes"
  ])("keeps a duration as a duration in %s", sig => {
    expect(parsed(sig).result.meta.canonical.clauses[0].clinicalAdjuncts?.condition).toBeUndefined();
  });

  it("keeps a typed alternative between two findings", () => {
    expect(parsed("1 tab daily. Hold for SBP < 100 or HR < 60").result.meta.canonical.clauses[0]
      .clinicalAdjuncts?.condition).toMatchObject({ kind: "not", condition: { kind: "any" } });
  });

  it("treats repeated separated holds as 'hold if' does", () => {
    const [byFor, byIf] = ["for", "if"].map(marker =>
      parsed("1 tab daily. Hold " + marker + " SBP < 100. Hold " + marker + " HR < 60."));
    expect(byFor.doses).toEqual([1]);
    expect(byFor.result.meta.canonical.clauses[0].clinicalAdjuncts?.condition)
      .toEqual(byIf.result.meta.canonical.clauses[0].clinicalAdjuncts?.condition);
  });

  it("does not turn an unregistered complement into a condition", () => {
    expect(parsed("1 tab daily. Hold for surgery").result.meta.canonical.clauses[0]
      .clinicalAdjuncts?.condition).toBeUndefined();
  });
});
