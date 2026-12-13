import { expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { selectedActionOrigin } from "../src/hpsg/action-binding";

it.each([
  ["Hold 3 tablets on Monday and take 2 tablets daily at bedtime or 3 tablets daily at bedtime.", 3, [2, 3], "mon"],
  ["Hold 2 tablets on Friday and take 2 tablets daily at bedtime or take 3 tablets daily at bedtime.", 2, [2, 3], "fri"],
  ["Hold 2 tablets on Friday and take 2 tablets every morning or 3 tablets every evening", 2, [2, 3], "fri"],
  ["Hold 1 tablet on Friday and take 2 tablets daily or 1 tablet daily or 3 tablets daily", 1, [2, 1, 3], "fri"]
] as const)("binds the weekday to its measured recipient in %s", (source, target, doses, day) => {
  const u = parseClauseSign(source)!.synsem.cont.utterance!;
  expect(u.pending).toBeUndefined();
  expect(u.members.map(m => m.synsem.head.dose?.value)).toEqual(doses);
  expect(new Set(u.members.map(m => m.choice!.groupId)).size).toBe(1);
  expect(new Set(u.members.map(m => m.choice!.branchId)).size).toBe(doses.length);
  expect(u.links.map(l => source.slice(l.sourceRange.start, l.sourceRange.end))).toEqual(doses.slice(1).map(() => "or"));
  const withholding = u.members[0].synsem.valence.instructionWithholding![0];
  const owner = selectedActionOrigin(withholding.frame);
  expect(owner.span).toEqual({ start: 0, end: source.indexOf(" and ") });
  expect(withholding.target.dose).toMatchObject({ value: target, unit: "tab" });
  for (const [i, member] of u.members.entries()) {
    const { head, cont } = member.synsem;
    const schedule = head.schedule!;
    if (source.includes("every")) expect(schedule).toMatchObject({ period: 1, periodUnit: "d", when: [i ? "EVE" : "MORN"] });
    else expect(schedule.frequency).toBe(1);
    expect(cont.clinicalAdjunct?.excludedWeekdays).toEqual(doses[i] === target ? [day] : undefined);
    if (doses[i] === target) {
      expect(schedule.dayOfWeek).toHaveLength(6);
      expect(schedule.dayOfWeek).not.toContain(day);
    } else expect(schedule.dayOfWeek).toBeUndefined();
    const ranges = schedule.sourceRanges!;
    expect(ranges.map(r => source.slice(r.start, r.end))).toEqual(
      source.includes("every") ? [i ? "every evening" : "every morning"] : source.includes("bedtime") ? ["daily", "at bedtime"] : ["daily"]);
    if (i) expect(ranges[0].start).toBeGreaterThan(u.links[i - 1].sourceRange.end);
  }
});
