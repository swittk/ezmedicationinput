import { expect, it } from "vitest";
import {
  AdviceForce, AdviceModality, AdvicePolarity, AdviceRelation, calculateTotalUnits,
  FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  projectCanonicalCourse, toFhirR5Dosages,
} from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
const forms = (p: ReturnType<typeof parseSig>) =>
  [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(value => structuredClone(value));

it.each([
  ["อาจไม่ทำให้ง่วงนอน.", true, false, false],
  ["อาจไม่ทำให้ง่วงซึมถ้ามีไข้.", true, true, false],
  ["กิน 1 เม็ดตอนเช้า. อาจไม่ทำให้ง่วงนอน. กิน 2 เม็ดเวลา 12:00.", true, false, true],
  ["อาจทำให้ง่วงซึมถ้ามีไข้.", false, true, false],
] as const)("keeps the original local modal effect and medication boundary in %s", (source, signed, guarded, measured) => {
  const parsed = parseSig(source, { locale: "th" });
  const verify = (input: ReturnType<typeof forms>[number]) => {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    const graphs = members.flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
    const effects = graphs.flatMap(graph => graph.actions.flatMap((action, index) =>
      action.predicate.lemma === "cause" ? [{ action, relations: (graph.relations ?? []).filter(r => r.toActionIndex === index) }] : []));
    expect(effects).toHaveLength(1);
    expect(effects[0].action).toMatchObject({ force: AdviceForce.Warning, predicate: { semanticClass: "effect" } });
    // อาจไม่ reports possibility; unlike a directed prohibition, it need not distinguish “may not” from “might not”.
    expect(signed ? [AdviceModality.May, AdviceModality.Might] : [AdviceModality.May]).toContain(effects[0].action.modality);
    expect(effects[0].action.args.some(arg => arg.role === "object" && (guarded
      ? arg.text === "ง่วงซึม" || arg.conceptId === "drowsiness"
      : arg.coding?.code === "79519003"))).toBe(true);
    expect(effects[0].action.polarity).toBe(signed ? AdvicePolarity.Negate : undefined);
    const ifRelations = effects[0].relations.filter(r => r.kind === AdviceRelation.If);
    expect(ifRelations.map(r => r.condition?.coding?.code)).toEqual(guarded ? ["386661006"] : []);
    expect(projectCanonicalCourse(course).fhir.flatMap(row =>
      row.additionalInstruction?.flatMap(item => item.coding?.map(code => code.code) ?? []) ?? []))
      .not.toContain("418639000");
    const medication = members.flatMap(member => member.amounts?.flatMap(amount =>
      amount.quantity?.value === undefined ? [] : [[amount.quantity.value, amount.quantity.unit, member.predicate]]) ?? []);
    expect(medication).toEqual(measured ? [[1, "tab", undefined], [2, "tab", undefined]] : []);
    const due = nextDueDosesDetailed(input, query).filter(v =>
      v.administration.amounts?.some(amount => amount.quantity?.value !== undefined));
    expect(due.map(v => [v.time.slice(11, 16), v.administration.amounts?.[0].quantity?.value]))
      .toEqual(measured ? [["08:00", 1], ["12:00", 2], ["08:00", 1], ["12:00", 2]] : []);
    if (measured) expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 6, unit: "tab" });
  };
  expect(parsed.meta.leftoverText).toBeUndefined();
  const done = new Set<string>();
  for (const wire of forms(parsed)) {
    verify(wire);
    for (const locale of ["en", "th"] as const) {
      const label = formatSig(wire, "long", { locale, realizationMode: "normalized" });
      const key = locale + ":" + label;
      if (done.has(key)) continue;
      done.add(key);
      const fresh = parseSig(label, { locale });
      expect(fresh.meta.leftoverText).toBeUndefined();
      for (const form of forms(fresh)) verify(form);
    }
  }
});
