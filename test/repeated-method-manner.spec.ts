import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("measured method with a repeated manner", () => {
  it.each([
    ["Apply 1 g cream BID; apply thinly", "thinly", "บางๆ", "420162004"],
    ["Apply 1 g cream BID. Apply a thin layer", "a thin layer", "บางๆ", "420162004"],
    ["Apply 1 g cream BID; apply sparingly", "sparingly", "เพียงเล็กน้อย", "420883007"],
    ["Apply 1 g cream BID; apply thickly", "thickly", "หนาๆ", "246703001"],
    ["Apply 1 g to right knee BID; apply gently", "gently", "เบาๆ", "418449005"],
    ["ทา 1 กรัม วันละ 2 ครั้ง; ทาเบาๆ", "gently", "เบาๆ", "418449005"],
    ["ทา 1 กรัม วันละ 2 ครั้ง; ทาบางๆ", "thinly", "บางๆ", "420162004"]
  ])("selects one amount and its complete linked manner in %s", (source, en, th, code) => {
    const selected = parseClauseSign(source).synsem;
    const member = selected.cont.utterance!.members[0];
    expect(member.sourceRange).toEqual({ start: 0, end: source.length });
    const [first, second] = member.synsem.valence.instructionActions!;
    const manner = member.synsem.valence.instructionManners![0];
    expect(member.synsem.head.dose?.actionBinding?.frame).toBe(first);
    expect(manner.frame).toBe(second);
    expect(second.args).toContain(manner.argument);
    expect(member.synsem.valence.instructions).toContain(manner.instruction);
    expect(first.span.end).toBeLessThan(second.span.start);
    expect(second.span.end).toBe(source.length);
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].syntax?.leftovers).toEqual([]);
    const query = {
      from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
    };
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(view);
      const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(members[0].additionalInstructions?.[0]?.coding?.[0]?.code).toBe(code);
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).split(en)).toHaveLength(2);
      const thai = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai.split(th)).toHaveLength(2);
      expect(thai).not.toContain(en);
      expect(nextDueDoses(view, { ...query, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "g" });
      expect(JSON.stringify(view)).toBe(before);
    }
  });

  it.each([
    ["Apply 1 g cream BID; apply gently then stop", "stop", "หยุด"],
    ["Apply 1 g cream BID; apply thinly and rub gently", "rub", "ถู"]
  ])("keeps the subsequent action without another administration in %s", (source, action, thai) => {
    const parsed = parseSig(source);
    const members = parsed.meta.canonical.course!.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.instructionGraph?.actions.map(frame => frame.predicate.lemma)).toEqual(["apply", "apply", action]);
    expect(formatSig(parsed.fhir, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
  });
});
