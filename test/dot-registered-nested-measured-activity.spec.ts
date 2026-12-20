import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (sig: ReturnType<typeof parseSig>) => [sig.meta.canonical.course!, fresh(sig.fhir),
  fresh(sig.fhirNext), fresh(toFhirR5Dosages(sig.fhir, sig.course))];
const time = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

it("keeps a measured activity subargument separate from the next independent dose", () => {
  const source = "Wash hands before applying 1 g to skin apply 2 g to skin";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const input of views(p)) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0], graph = member.syntax?.instructionGraph;
    expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "g" });
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["wash", "apply"]);
    expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "g" }
    }));
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1
    }));
    expect(nextDueDoses(input, time)).toEqual([]);
  }
});

it.each([
  ["Wash hands after applying 1 FTU to left arm twice daily", "wash", "apply", "left arm", 1, "FTU", AdviceRelation.After, undefined],
  ["ล้างมือหลังหยอดตาขวา 1 หยด วันละ 2 ครั้ง", "wash", "instill", "ตาขวา", 1, "drop", AdviceRelation.After, { locale: "th" }],
  ["Wipe down hands before injecting 2 mL twice daily", "decontaminate", "inject", undefined, 2, "mL", AdviceRelation.Before, {
    instructionActionMap: { "wipe down": { ...getMedicationInstructionAction("wash")!,
      code: "decontaminate", display: "Wipe down", aliases: ["wipe down"], i18n: {} } }
  }],
] as const)("receives the original measured Event on the completed governor: %s",
  (source, governor, nested, site, amount, unit, relation, options) => {
    const p = parseSig(source, options as ParseOptions | undefined);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const input of views(p)) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax?.instructionGraph;
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: amount, unit });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      if (site) {
        const actual = graph?.actions.find(a => a.predicate.lemma === nested)?.args
          .find(a => a.role === AdviceArgumentRole.Site);
        expect(actual?.text).toContain(site);
      }
      const previous = graph?.actions.findIndex(a => a.predicate.lemma === governor);
      expect(previous).toBeGreaterThanOrEqual(0);
      const index = graph?.actions.findIndex(a => a.predicate.lemma === nested);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(graph?.actions[previous!].args.some(a => a.role === AdviceArgumentRole.Amount)).toBe(false);
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: relation, fromActionIndex: previous, toActionIndex: index
      }));
    }
  });

it("keeps a separate ordinary administration between measured Events", () => {
  const source = "Wash hands before applying 1 g to skin apply 2 g to skin at 20:00. " +
    "Take 1 tablet at 10:00. Wash hands before applying 2 g to skin apply 3 g to skin at 21:00.";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const input of views(p)) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.amounts?.[0]?.quantity?.unit]))
      .toEqual([[2, "g"], [1, "tab"], [3, "g"]]);
    const measured = (i: number) => members[i].syntax?.instructionGraph?.actions[1]?.args
      .find(a => a.role === AdviceArgumentRole.Amount)?.quantity?.value;
    expect([measured(0), measured(2)]).toEqual([1, 2]);
    expect(members[1].syntax?.instructionGraph?.actions ?? []).toEqual([]);
    expect(nextDueDoses(input, { ...time, limit: 3 })).toEqual([
      "2027-01-01T10:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-01T21:00:00+00:00"
    ]);
  }
});
