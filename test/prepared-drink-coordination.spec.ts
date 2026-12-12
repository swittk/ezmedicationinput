import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, registerInstructionActionLocaleAdapter } from "../src";

it.each([false, true])("selects the consumer of a measured preparation with stock or forwarded action wording (%s)", forwarding => {
  const saved = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  if (forwarding) registerInstructionActionLocaleAdapter({ ...saved, render(...args) {
    calls++;
    return saved.render(...args);
  } });
  try {
    for (const [amount, liquid, cadence] of [[2.5, "juice", "twice"], [5, "milk", "once"]] as const) {
      const parsed = parseSig(`Measure ${amount} mL, mix with ${liquid} and drink ${cadence} daily`);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].method?.text).toBe("Drink");
        expect(members[0].amounts).toMatchObject([{ quantity: { value: amount, unit: "mL" } }]);
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: cadence === "twice" ? 2 : 1,
          period: 1, periodUnit: "d" });
        const actions = members[0].syntax!.instructionGraph!.actions;
        expect(actions.map(a => a.predicate.lemma)).toEqual(["measure", "mix", "drink"]);
        expect(actions[1].args).toHaveLength(1);
        expect(actions[1].args[0].text).toBe(liquid);
      }
    }
    if (forwarding) expect(calls).toBeGreaterThan(0);
    const mixed = parseSig("Measure 10 mL, mix with water and juice twice daily");
    expect(mixed.fhir[0].method?.text).toBeUndefined();
    expect(mixed.longText).toContain("with water and juice");
  } finally {
    if (forwarding) registerInstructionActionLocaleAdapter(saved);
  }
});
