import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, importCanonicalCourse, parseSig } from "../src";

describe("governed handling on independent measured occurrences", () => {
  it.each([
    { sig: "Take 1 tablet daily; swallow whole without peeling or crushing. Take 2 tablets at 20:00",
      tail: "peeling or crushing" },
    { sig: "รับประทาน 1 เม็ด วันละครั้ง; กลืนทั้งเม็ดโดยไม่หักหรือบด. รับประทาน 2 เม็ด เวลา 20:00",
      tail: "หักหรือบด" }
  ])("keeps the full uncoded activity on its own measured occurrence: $sig", ({ sig, tail }) => {
    const parsed = parseSig(sig);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
      expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      const actions = members[0].syntax?.instructionGraph?.actions;
      expect(actions?.map(a => a.predicate.lemma)).toEqual(["swallow"]);
      expect(actions![0].polarity).not.toBe(AdvicePolarity.Negate);
      const activity = actions![0].args.find(arg => arg.role === AdviceArgumentRole.Activity);
      expect(activity).toMatchObject({ relation: AdviceRelation.Without, text: tail });
      expect(activity?.coding).toBeUndefined();
      expect(members[1].syntax?.instructionGraph?.actions?.some(a => a.predicate.lemma === "swallow")).not.toBe(true);
    }
  });
  it("keeps each independently measured amount with its own governed instruction across repeated sentences", () => {
    const sig = [1, 2, 3, 4].map(n => `Take ${n} tablets daily; swallow whole without peeling or crushing`).join(". ");
    const parsed = parseSig(sig);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
      expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3, 4]);
      for (const m of members) {
        const actions = m.syntax?.instructionGraph?.actions;
        expect(actions?.map(a => a.predicate.lemma)).toEqual(["swallow"]);
        expect(actions![0].args.find(arg => arg.relation === AdviceRelation.Without)?.text).toBe("peeling or crushing");
      }
    }
  });
});

describe("a measured instruction with a governed opaque Activity", () => {
  it.each([
    ["Swallow 1 tablet without peeling or crushing and take 2 tablets at 20:00", "peeling or crushing"],
    ["กลืน 1 เม็ดโดยไม่หักหรือบด; รับประทาน 2 เม็ด เวลา 20:00", "หักหรือบด"]
  ])("retains each explicit Amount and the original local Activity across fresh wire views: %s", (source, text) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
      expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(members.map(m => m.choice)).toEqual([undefined, undefined]);
      const actions = members[0].syntax?.instructionGraph?.actions;
      expect(actions?.map(a => a.predicate.lemma)).toEqual(["swallow"]);
      const activity = actions![0].args.find(a => a.role === AdviceArgumentRole.Activity && a.relation === AdviceRelation.Without);
      expect(activity?.text).toBe(text);
      expect(activity?.coding).toBeUndefined();
      expect(members[1].syntax?.instructionGraph?.actions?.some(a => a.predicate.lemma === "swallow")).not.toBe(true);
    }
  });
  it("keeps a genuine disjunction between two independently measured instructions as a choice", () => {
    const parsed = parseSig("Swallow 1 tablet or take 2 tablets at 20:00");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
      expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(members[0].choice?.groupId).toBeTruthy();
      expect(members[1].choice?.groupId).toBe(members[0].choice?.groupId);
      expect(members[1].choice?.branchId).not.toBe(members[0].choice?.branchId);
    }
  });
});
