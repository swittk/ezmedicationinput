import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, nextDueDoses } from "../src";
import { expectNoMedicineSupply, expectRegisteredWashAndDry, isolationQuery, registeredSourceMeaning } from "./helpers/registered-source-meaning";

it("checks the declared Adjacent production for a scheduled procedure", () => {
  const source = "Shampoo with the medication then leave for 5 minutes then rinse thoroughly. Use twice weekly";
  const { originalMembers, forms } = registeredSourceMeaning(source);
  expect(originalMembers.flatMap(member => member.valence.instructionActions ?? []).map(action => action.sourceText))
    .toEqual(["Shampoo with the medication", "leave for 5 minutes", "rinse thoroughly", "Use"]);
  for (const { input, members } of forms) {
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    expect(members.some(member => member.schedule?.recurrence?.courseLength !== undefined)).toBe(false);
    const owner = members.find(member => member.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "leave"));
    expect(owner?.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "wk" });
    const graph = owner?.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["shampoo", "leave", "rinse", "use"]);
    expect(graph?.actions[1]?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration, quantity: { value: 5, unit: "min" }
    }));
    expect(graph?.relations?.filter(link => link.kind === AdviceRelation.Then && link.text === "then")
      .map(link => [link.fromActionIndex, link.toActionIndex])).toEqual([[0, 1], [1, 2]]);
    expectNoMedicineSupply(input);
  }
});
it("checks the declared Adjacent production for ordered procedures", () => {
  const source = "Wash hands; dry hands.";
  expectRegisteredWashAndDry(source);
  const { originalMembers, forms } = registeredSourceMeaning(source);
  expect(originalMembers.flatMap(member => member.valence.instructionActions ?? []).map(action => action.sourceText))
    .toEqual(["Wash hands", "dry hands"]);
  for (const { input, members } of forms) {
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    const graph = members.find(member => member.syntax?.instructionGraph)?.syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.args[0].text])).toEqual([["wash", "hands"], ["dry", "hands"]]);
    const relation = graph?.relations?.find(link => link.fromActionIndex === 0 && link.toActionIndex === 1);
    expect(relation?.span && source.slice(relation.span.start, relation.span.end)).toBe(";");
    expectNoMedicineSupply(input);
  }
  const reversed = registeredSourceMeaning("Dry hands; wash hands.");
  for (const { input, members } of reversed.forms) {
    expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
      .map(action => action.predicate.lemma)).toEqual(["dry", "wash"]);
    expectNoMedicineSupply(input);
  }
});
it("checks the declared Adjacent production for prepared ingestion", () => {
  const source = "Dissolve 1 tablet in water and drink after breakfast.";
  const { originalMembers, forms } = registeredSourceMeaning(source);
  expect(originalMembers.map(member => [member.head.dose?.value, member.head.schedule?.when]))
    .toEqual([[1, ["PCM"]]]);
  for (const { input, members } of forms) {
    const [dose] = members.filter(member => member.amounts?.length);
    expect(members.flatMap(member => member.amounts?.map(amount => amount.quantity) ?? [])).toEqual([
      expect.objectContaining({ value: 1, unit: "tab" })
    ]);
    expect(dose?.schedule?.recurrence?.anchors).toEqual(["PCM"]);
    const actions = dose?.syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(action => action.predicate.lemma)).toEqual(["dissolve", "drink"]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, text: "water" }));
    expect(actions[1].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Time, text: "breakfast", relation: AdviceRelation.After
    }));
    const query = { ...isolationQuery, limit: 2, eventClock: { PCM: "08:45" } };
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:45:00+00:00", "2027-01-05T08:45:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});
it("checks the declared Utterance production for a prepared time choice", () => {
  const source = "Pour 2 mL into a cup and apply to the wound at 09:00 or at 18:00.";
  const { originalMembers, forms } = registeredSourceMeaning(source);
  expect(originalMembers.map(member => [member.head.dose?.value, member.head.schedule?.timeOfDay]))
    .toEqual([[2, ["09:00:00"]], [2, ["18:00:00"]]]);
  for (const { input, members } of forms) {
    const choices = members.map(member => member.choice!);
    expect(choices[0]?.groupId).toBe(choices[1]?.groupId);
    expect(choices[0]?.branchId).not.toBe(choices[1]?.branchId);
    expect(() => nextDueDoses(input, isolationQuery))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      expect(member.target?.text).toBe("wound");
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      const choice = choices[index];
      const query = { ...isolationQuery, limit: 1, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T" + (index ? "18" : "09") + ":00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "mL" });
    }
  }
});

it("checks the typed marked-adjunct declaration in an ordered procedure", () => {
  const source = "เขย่าขวดก่อนใช้; เทลงฝ่ามือ; ผสมน้ำเล็กน้อย; ถูให้เกิดฟอง; ใช้ล้างเฉพาะอวัยวะเพศภายนอก; ล้างออกด้วยน้ำสะอาด; ห้ามสวนล้างช่องคลอด";
  const { originalMembers, forms } = registeredSourceMeaning(source, "th");
  const expected = ["shake", "pour", "mix", "rub", "wash", "rinse", "douche"];
  expect(originalMembers.flatMap(member => member.valence.instructionActions ?? []).map(action => action.predicate.lemma))
    .toEqual(expected);
  for (const { input, members } of forms) {
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(expected);
    for (const action of actions.slice(0, -1)) expect(action.polarity).not.toBe(AdvicePolarity.Negate);
    expect(actions[4].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Site, coding: expect.objectContaining({ code: "362207005" })
    }));
    expect(actions[6]).toMatchObject({
      polarity: AdvicePolarity.Negate, args: [{ role: AdviceArgumentRole.Site, coding: { code: "76784001" } }]
    });
    expectNoMedicineSupply(input);
  }
});
