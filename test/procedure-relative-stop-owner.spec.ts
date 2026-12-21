import { expect, it } from "vitest";
import { AdviceArgumentRole, getMedicationInstructionAction, importCanonicalCourse, parseSig, type ParseOptions } from "../src";

const options: ParseOptions = {
  instructionConceptMap: { filtration: { role: AdviceArgumentRole.Activity, code: "clinic-filtration", display: "filtration" } },
  instructionActionMap: { filtration: { code: "filter", display: "Filter", semanticClass: "administration",
    acceptsAmount: true, definesDose: true, administrationMethod: { system: "urn:clinic", code: "flt", display: "Filter" } } }
};

function views(text: string) {
  const p = parseSig(text, options);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext].map(input => importCanonicalCourse(JSON.parse(JSON.stringify(input))));
}

it.each([
  ["Take 1 tablet daily; stop within 12 hours after filtration", "within", 12, "h", "after", "clinic-filtration"],
  ["รับประทาน 1 เม็ด วันละ 1 ครั้ง หยุดยา 2 วันหลังฟอกไต", "after", 2, "d", "after", "dialysis-procedure"]
] as const)("retains both governors on the Stop and none on the standing dose: %s", (text, measure, value, unit, event, conceptId) => {
  for (const course of views(text)) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const dose = rows[0];
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(dose.schedule?.recurrence?.frequency).toBe(1);
    expect(dose.schedule?.recurrence?.activityTiming).toBeUndefined();
    const actions = dose.syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.predicate.lemma)).toEqual(["stop"]);
    expect(actions[0].args).toEqual([
      expect.objectContaining({ role: "duration", relation: measure, quantity: { value, unit } }),
      expect.objectContaining({ role: "activity", relation: event, conceptId })
    ]);
  }
});

it("keeps the Stop on its own administration while leaving the homograph's independent measured reading intact", () => {
  for (const course of views("Take 1 tablet daily; stop 2 days before filtration. Take 2 tablets at bedtime.")) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].syntax!.instructionGraph!.actions.map(a => a.predicate.lemma)).toEqual(["stop"]);
    expect(rows[1].syntax?.instructionGraph?.actions?.some(a => a.predicate.lemma === "stop")).not.toBe(true);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
  for (const course of views("Filtration 2 tablets at bedtime")) {
    const dose = course.stages[0].administrations[0];
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(dose.method?.coding?.[0].code).toBe("flt");
  }
});

it("keeps each measured dose with its own Stop offset across independent sentences", () => {
  const text = "Take 1 tablet daily; stop 2 days before dialysis. " +
    "Take 2 tablets daily; stop 3 days after surgery. " +
    "Take 3 tablets daily; stop 4 days before filtration.";
  for (const course of views(text)) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(dose => [dose.amounts?.[0]?.quantity?.value,
      dose.syntax?.instructionGraph?.actions.map(a =>
        [a.predicate.lemma, a.args[0]?.quantity?.value, a.args[1]?.relation])])).toEqual([
      [1, [["stop", 2, "before"]]], [2, [["stop", 3, "after"]]], [3, [["stop", 4, "before"]]]
    ]);
  }
});

it("distinguishes registered duration-activity owners without keying on the verb surface", () => {
  const parser: ParseOptions = { instructionActionMap: {
    preparewait: { ...getMedicationInstructionAction("wait")!, code: "local-wait", display: "Preparewait" },
    cease: { ...getMedicationInstructionAction("stop")!, code: "local-stop", display: "Cease" }
  } };
  const wait = parseSig("Preparewait 5 minutes before 1 drop in right eye at 08:00, then 1 drop in left eye", parser);
  for (const input of [wait.meta.canonical.course!, wait.fhir, wait.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
    expect(rows.map(row => row.delayMinutes)).toEqual([undefined, undefined]);
  }
  const stop = parseSig("Take 1 tablet daily; cease 3 days before dialysis", parser);
  expect(stop.meta.leftoverText).toBeFalsy();
  for (const input of [stop.meta.canonical.course!, stop.fhir, stop.fhirNext]) {
    const [dose] = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations;
    expect(dose.amounts?.[0]?.quantity?.value).toBe(1);
    expect(dose.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
      predicate: expect.objectContaining({ lemma: "local-stop" }),
      args: [expect.objectContaining({ role: "duration", relation: "before" }),
        expect.objectContaining({ role: "activity", conceptId: "dialysis-procedure", relation: "before" })]
    }));
  }
});

it.each([
  "Take 1 tablet daily stop 2 days before dialysis. Take 2 tablets daily stop 3 days after surgery.",
  "รับประทาน 1 เม็ด วันละ 1 ครั้ง หยุดยา 2 วันก่อนผ่าตัด. รับประทาน 2 เม็ด วันละ 1 ครั้ง หยุดยา 3 วันหลังฟอกไต."
])("keeps every time displacement on its locally selected unmarked Stop: %s", text => {
  for (const course of views(text)) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(r => r.syntax?.instructionGraph?.actions.map(a => [a.predicate.lemma,
      a.args[0]?.quantity?.value, a.args[1]?.relation]))).toEqual([
      [["stop", 2, "before"]], [["stop", 3, "after"]]
    ]);
    expect(rows.map(r => r.schedule?.recurrence?.activityTiming)).toEqual([undefined, undefined]);
  }
});
