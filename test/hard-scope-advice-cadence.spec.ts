import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const provider = {
  instructionActionMap: { crumble: { code: "crumble-test", display: "Crumble", semanticClass: "manipulate" as const,
    procedural: true, acceptsAmount: true, definesDose: true, argumentParserConfig: { directObjectRole: "object" as const } } }
};
const interval = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };

function wires(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["Take 1 tablet at noon and take 2 tablets at bedtime. Do not chew or swallow twice daily.", "swallow", "and"],
  ["Take 1 tablet at noon then take 2 tablets at bedtime. Do not chew or swallow twice daily.", "swallow", "then"],
  ["Take 1 tablet at noon or take 2 tablets at bedtime. Do not chew or swallow twice daily.", "swallow", "or"],
  ["Take 1 tablet at noon and take 2 tablets at bedtime. Do not chew or shake twice daily.", "shake", "and"],
  ["Take 1 tablet at noon and take 2 tablets at bedtime. Do not chew or crumble twice daily.", "crumble-test", "and"],
  ["กินยา 1 เม็ดตอนเที่ยง และกิน 2 เม็ดก่อนนอน. ห้ามเคี้ยวหรือกลืน วันละ 2 ครั้ง.", "swallow", "and"]
] as const)("keeps an actual hard-sentence advice cadence out of medication timing in %s", (text, peer, relation) => {
  const parsed = parseSig(text, peer === "crumble-test" ? provider : undefined);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const canonical = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(canonical.map(row => row.syntax?.schedule?.when)).toEqual([["NOON"], ["HS"]]);
  expect(canonical.map(row => row.syntax?.schedule?.frequency)).toEqual([undefined, undefined]);
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.map(amount => [amount.quantity.value, amount.quantity.unit]))).toEqual([[[1, "tab"]], [[2, "tab"]]]);
    if (relation === "or") {
      expect(rows[0].choice?.groupId).toBeDefined();
      expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    }
    for (const row of rows) {
      const actions = row.syntax?.instructionGraph?.actions ?? [];
      const warning = actions.find(action => action.predicate.lemma === peer);
      expect(warning?.polarity).toBe("negate");
      expect(warning?.args.find(arg => arg.role === "time")?.coding?.code).toBe("BID");
    }
  }
});

it("keeps authored advice duration out of the two actual due-dose clocks", () => {
  const parsed = parseSig("Take 1 tablet at 09:00 and take 2 tablets at 21:00. Do not chew or swallow once daily for 5 days.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    for (const row of rows) {
      const warning = row.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "swallow");
      expect(warning?.polarity).toBe("negate");
      expect(warning?.args.find(arg => arg.role === "time")?.coding?.code).toBe("QD");
      expect(warning?.args.find(arg => arg.role === "duration")?.quantity).toMatchObject({ value: 5, unit: "d" });
    }
    expect(nextDueDoses(wire, interval)).toEqual([
      "2027-01-04T09:00:00+00:00", "2027-01-04T21:00:00+00:00",
      "2027-01-05T09:00:00+00:00", "2027-01-05T21:00:00+00:00"
    ]);
  }
});

it("does not take away the actual medication cadence when no later directive claims it", () => {
  const parsed = parseSig("Take 1 tablet at noon and take 2 tablets at bedtime twice daily.");
  const rows = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(rows.map(row => row.syntax?.schedule?.frequency)).toEqual([undefined, 2]);
});
