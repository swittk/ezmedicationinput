import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import * as Q901 from "../src/index";
import { cadenceNominalEnd as release628CadenceEnd } from "../src/hpsg/rules/timing-rules";
import { lexInput as release628Lex } from "../src/lexer/lex";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const parsedViews = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
};

describe("FULL6282200340 complete transition and cadence ownership", () => {
  const day = FhirPeriodUnit.Day;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });

  it("B03 returns the whole registered night feed up to the condition while retaining ordinary Night", () => {
    const options: Q901.ParseOptions = { instructionConceptMap: {
      "night feed": { code: "night-feed", display: "night feed", role: AdviceArgumentRole.MealState }
    } };
    const saved = structuredClone(options);
    const source = "Take 1 tablet every night feed if nausea persists";
    const tokens = release628Lex(source);
    const from = tokens.findIndex(x => x.original === "every");
    const limit = tokens.findIndex(x => x.original === "if");
    expect(from).toBeGreaterThan(0);
    expect(release628CadenceEnd({ tokens, options, limit }, from)).toBe(limit);
    const counted = release628Lex("once every night feed");
    expect(release628CadenceEnd({ tokens: counted, options }, 0)).toBe(counted.length);
    const plain = parseSig("Take 1 tablet every night", options);
    const slot = plain.meta.canonical.course!.stages[0].administrations[0];
    expect(slot.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(slot.schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
    expect(options).toStrictEqual(saved);
  });

  it("B05 keeps an opaque pulse observation beside the independent typed pressure threshold", () => {
    const head = "Take 1 tablet daily only if ";
    const sbp = "SBP is below 90 mmHg";
    const observation = "pulse is over 100 bpm for 2 hours";
    for (const scope of ["combined", "standalone", "threshold"]) {
      const source = head + (scope === "standalone" ? observation :
        sbp + " and " + (scope === "combined" ? observation : "pulse > 100"));
      for (const input of parsedViews(source)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject(daily());
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        const opaque = { kind: "text", text: observation };
        if (scope === "standalone") expect(member.predicate).toMatchObject(opaque);
        else expect(member.predicate).toMatchObject({ kind: "all", conditions: [
          { kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg" },
          scope === "combined" ? opaque : { kind: "measurement", name: "pulse", operation: "gt", value: 100 }
        ] });
        expect(input).toStrictEqual(before);
      }
    }
  });
});
