import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const prefix = "Take one tablet twice daily. ";

function views(source: string) {
  const parsed = parseSig(source, { locale: "en" });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(value => {
    const input = JSON.parse(JSON.stringify(value));
    const members = importCanonicalCourse(input).stages[0].administrations;
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    return { members, en, th, input };
  });
}

describe("follow-up after a guarded medication reference", () => {
  it.each([
    ["If you have a fever, do not take it and call your doctor.", [0, 1]],
    ["Do not take it if you have a fever and call your doctor.", [0]]
  ] as const)("retains the selected IF scope in %s", (tail, targets) => {
    for (const { members, en, th, input } of views(prefix + tail)) {
      expect(members).toHaveLength(1);
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(2);
      expect(graph.actions[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "take" } });
      expect(graph.actions[1]).toMatchObject({ force: "sequence", predicate: { lemma: "call" },
        args: [{ conceptId: "doctor" }] });
      expect(graph.actions[1].polarity).not.toBe("negate");
      expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual(targets);
      expect(en).toMatch(/do not take it/i);
      expect(en).toContain("call your doctor");
      expect(en).not.toMatch(/do not call/i);
      expect(th).toContain("ห้ามรับประทาน");
      expect(th).toContain("โทรติดต่อแพทย์ของคุณ");
      expect(th).not.toContain("ห้ามโทร");
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-01-02T00:00:00Z",
        from: "2026-01-02T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }).totalUnits).toBe(2);
    }
  });

  it.each([
    "If dizzy, do not take it and call the clinic.",
    "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, do not take it and call clinic.",
    prefix + "If dizzy, do not take it and contact your doctor.",
    prefix + "If dizzy, do not take it and consult your doctor.",
    prefix + "If dizzy, do not take it and seek medical attention."
  ])("selects the affirmative follow-up in %s", source => {
    for (const { members } of views(source)) {
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.force)).toEqual(["warning", "sequence"]);
      expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
    }
  });

  it.each([
    "and do not call your doctor", "or call your doctor", "and drive", "and contact the skin",
    "and contact the syringe", "and contact water", "and call the clinic or drive"
  ])("keeps prohibited and non-recipient actions in %s", tail => {
    for (const { members } of views(prefix + "If dizzy, do not take it " + tail + ".")) {
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.length).toBeGreaterThan(1);
      for (const action of actions) expect(action.polarity).toBe("negate");
    }
  });

  it.each([
    ["Take 1 tablet every morning and 2 tablets at bedtime.", "", 1],
    ["Take 1 tablet every morning and 2 tablets at bedtime.", " Call the clinic.", 2],
    ["Take 1 tablet in the morning or 2 tablets in the evening.", "", 2]
  ] as const)("keeps authored calls distinct across %s and %s", (schedule, extra, count) => {
    for (const { members, en, th } of views(schedule + " If dizzy, do not take it and call the clinic." + extra)) {
      expect(members).toHaveLength(2);
      expect(en.match(/call the clinic/gi)).toHaveLength(count);
      expect(th.match(/โทรติดต่อคลินิก/g)).toHaveLength(count);
      expect(en).not.toMatch(/do not call/i);
      expect(th).not.toContain("ห้ามโทร");
    }
  });
});

it.each([["and", undefined], ["or", "negate"]] as const)(
  "keeps the prescribed clock independent of the %s-linked safety advice in fresh exports", (link, callPolarity) => {
    const p = parseSig("Take 1 tablet at 07:15 daily. If dizzy, do not take it " + link + " call the clinic.");
    expect(p.meta.leftoverText).toBeFalsy();
    const from = "2027-01-01T00:00:00Z";
    for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const wire = JSON.parse(JSON.stringify(value));
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity]))
        .toEqual([["take", "negate"], ["call", callPolarity]]);
      expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
      const due = nextDueDosesDetailed(wire, { orderedAt: from, from, timeZone: "UTC", limit: 2 });
      expect(due.map(d => [d.time.slice(0, 16), d.administration.amounts?.[0].quantity?.value]))
        .toEqual([["2027-01-01T07:15", 1], ["2027-01-02T07:15", 1]]);
    }
  });
