import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionActionMap: { wardwarn: {
  ...getMedicationInstructionAction("avoid")!, code: "wardwarn", aliases: ["wardwarn"],
  display: "Wardwarn", i18n: { en: "Wardwarn" }
} } };

it.each([
  ["Apply 1 g to the left knee daily. Avoid contact with eyes.", "g", "82169009", 1,
    "avoid", "contact", "eyes", ["avoid"], {}],
  ["Take 1 tablet daily. Wardwarn direct contact with the right eye.", "tab", undefined, 1,
    "wardwarn", "direct contact", "the right eye", ["wardwarn"], custom],
  ["Apply 1 g cream BID; avoid contact with eyes and call your doctor", "g", undefined, 2,
    "avoid", "contact", "eyes", ["apply", "avoid", "call"], {}],
] as const)("keeps the warning's Site off the independent medication: %s", (text, unit, target,
  frequency, warning, object, site, lemmas, options) => {
  const p = parseSig(text, options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const c = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const all = c.stages.flatMap(s => s.administrations);
    expect(all).toHaveLength(1);
    const m = all[0];
    expect(m.amounts?.map(a => [a.quantity.value, a.quantity.unit])).toEqual([[1, unit]]);
    expect(m.target?.coding?.[0].code).toBe(target);
    expect(m.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    const actions = m.syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(a => a.predicate.lemma)).toEqual(lemmas);
    const frame = actions.find(a => a.predicate.lemma === warning)!;
    expect(frame.force).toBe("warning");
    expect(frame.args.map(arg => [arg.role, arg.relation, arg.text])).toEqual([
      ["object", undefined, object], ["site", "with", site]
    ]);
  }
});

it.each([
  ["Contact your doctor", "contact", "your doctor"],
  ["Avoid swallowing the tablet", "swallow", "the tablet"],
  ["หลีกเลี่ยงการสัมผัสดวงตา", "touch", "ดวงตา"]
])("preserves a separate action instead of inventing a warning Site: %s", (text, verb, object) => {
  const p = parseSig("Take 1 tablet daily. " + text);
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const actions = rows[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(a => a.predicate.lemma)).toEqual([verb]);
    expect(actions?.[0].args.map(arg => [arg.role, arg.text])).toEqual([["object", object]]);
  }
});
