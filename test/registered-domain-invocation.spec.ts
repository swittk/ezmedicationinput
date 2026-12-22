import { expect, it } from "vitest";
import { AdviceRelation, FhirPeriodUnit, calculateTotalUnits, nextDueDoses } from "../src";
import { expectNoMedicineSupply, isolationQuery, registeredSourceMeaning } from "./helpers/registered-source-meaning";

const mon = "2027-01-04T08:00:00+00:00";
const thurs = "2027-01-07T20:00:00+00:00";

it.each(["Adjacent", "Event", "Utterance"] as const)(
  "honors the registered %s declaration on actual calendar operands", name => {
    const source = "Take 1 tablet at 08:00 on Monday and at 20:00 on Thursday.";
    const { originalMembers, forms } = registeredSourceMeaning(source);
    const schedules = originalMembers.map(member => member.head.schedule);
    if (name === "Adjacent") {
      expect(originalMembers.map(member => [member.head.dose?.value, member.head.dose?.unit]))
        .toEqual([[1, "tab"], [1, "tab"]]);
      for (const { members } of forms) expect(members.flatMap(member => member.amounts?.map(amount => amount.quantity) ?? []))
        .toEqual([expect.objectContaining({ value: 1, unit: "tab" }), expect.objectContaining({ value: 1, unit: "tab" })]);
    } else if (name === "Event") {
      expect(schedules.map(schedule => [schedule?.timeOfDay, schedule?.dayOfWeek]))
        .toEqual([[["08:00:00"], ["mon"]], [["20:00:00"], ["thu"]]]);
      for (const { members } of forms) expect(members.map(member =>
        [member.schedule?.recurrence?.clocks, member.schedule?.recurrence?.dayOfWeek]))
        .toEqual([[["08:00:00"], ["mon"]], [["20:00:00"], ["thu"]]]);
    } else {
      for (const { input, members } of forms) {
        expect(members.some(member => member.choice !== undefined)).toBe(false);
        expect(nextDueDoses(input, { ...isolationQuery, limit: 2 })).toEqual([mon, thurs]);
        expect(calculateTotalUnits({ dosage: input, ...isolationQuery, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      const alternative = registeredSourceMeaning(source.replace(" and ", " or "));
      for (const { input, members } of alternative.forms) {
        const choices = members.map(member => member.choice!);
        expect(choices[0]?.groupId).toBe(choices[1]?.groupId);
        expect(choices[0]?.branchId).not.toBe(choices[1]?.branchId);
        expect(() => nextDueDoses(input, isolationQuery))
          .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
        for (const [i, choice] of choices.entries()) {
          expect(nextDueDoses(input, { ...isolationQuery, limit: 1,
            alternativeChoices: { [choice.groupId]: choice.branchId } })).toEqual([i ? thurs : mon]);
        }
      }
    }
  });

it("honors the declared Adjacent admission while joining independently guarded Thai directives", () => {
  const source = "ถ้าระคายเคือง ล้างหน้า ถ้าผิวแดง ล้างมือ";
  const { originalMembers, forms } = registeredSourceMeaning(source, "th");
  expect(originalMembers.flatMap(member => member.valence.instructionActions ?? []).map(action => action.sourceText))
    .toEqual(["ล้างหน้า", "ล้างมือ"]);
  for (const { input, members } of forms) {
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    const conditions = members.flatMap(member => {
      const graph = member.syntax?.instructionGraph;
      return (graph?.relations ?? []).filter(relation => relation.kind === AdviceRelation.If)
        .map(relation => [relation.condition?.text, graph?.actions[relation.toActionIndex]?.sourceText]);
    });
    expect(conditions).toEqual([["ระคายเคือง", "ล้างหน้า"], ["ผิวแดง", "ล้างมือ"]]);
    expectNoMedicineSupply(input);
  }
});

it("honors the declared Utterance admission of independently punctuated applications", () => {
  const source = "Apply to the wound with gauze daily.; Apply to the arm with cotton once daily.";
  const { originalMembers, forms } = registeredSourceMeaning(source);
  expect(originalMembers.flatMap(member => member.valence.instructionActions ?? []).map(action => action.sourceText))
    .toEqual(["Apply to the wound with gauze", "Apply to the arm with cotton"]);
  for (const { input, members } of forms) {
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    for (const [site, material, other] of [["wound", "gauze", "cotton"], ["arm", "cotton", "gauze"]]) {
      const recipient = members.find(member => member.target?.text === site);
      expect(recipient?.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const advice = (recipient?.additionalInstructions ?? []).map(item => item.text).join(" ");
      expect(advice).toContain(material);
      expect(advice).not.toContain(other);
    }
    expectNoMedicineSupply(input);
  }
});
