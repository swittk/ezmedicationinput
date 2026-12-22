import { expect, it } from "vitest";
import { type AdviceFrame, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

function checkDose(result: ReturnType<typeof parseSig>, times: string[], totalUnits: number, local: string) {
  for (const input of views(result)) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const mix = stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
    expect(mix.args.find(a => a.role === "time")?.text).toBe(local);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(times);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits, unit: "mL" });
  }
}

const evening = ["2027-01-04T21:00:00+00:00", "2027-01-05T21:00:00+00:00"];
const morning = ["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"];

it("separates the mixing frequency from a measured oral dose at a fixed clock", () => {
  checkDose(parseSig("Mix 1 sachet twice daily in 30 mL water then 5 mL by mouth at 9 pm"), evening, 35, "twice daily");
  checkDose(parseSig("Mix 1 sachet twice daily in 30 mL water then take 5 mL by mouth at 9 pm"), evening, 35, "twice daily");
});

it("keeps the morning dose separate from both timed mixing instructions", () => {
  checkDose(parseSig("Mix 1 sachet twice daily in 30 mL water then 5 mL by mouth each morning"), morning, 35, "twice daily");
  checkDose(parseSig("ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร แล้ว 5 มิลลิลิตร ตอนเช้า"), morning, 35, "วันละ 2 ครั้ง");
});

it.each([
  ["รับประทาน 5 มิลลิลิตร ตอนเช้า", morning, 35],
  ["5 มิลลิลิตร เวลา 21:00", evening, 35],
  ["5 มิลลิลิตร ทันที", ["2027-01-04T00:00:00+00:00"], 5]
] as const)("keeps only the independently measured successor executable: %s", (successor, times, totalUnits) => {
  const result = parseSig("ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร แล้ว " + successor);
  for (const source of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
    const input = structuredClone(source);
    expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(dose => [
      dose.time, dose.administration.amounts?.[0]?.quantity?.value, dose.administration.amounts?.[0]?.quantity?.unit
    ])).toEqual(times.map(time => [time, 5, "mL"]));
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits, unit: "mL", quantityKind: "scheduled" });
    const mix: AdviceFrame[] = [];
    for (const stage of importCanonicalCourse(input).stages)
      for (const administration of stage.administrations)
        for (const action of administration.syntax?.instructionGraph?.actions ?? [])
          if (action.predicate.lemma === "mix") mix.push(action);
    expect(mix).toHaveLength(1);
    expect(mix[0].args.find(arg => arg.role === "time")).toMatchObject({ text: "วันละ 2 ครั้ง", normalized: "BID" });
    expect(mix[0].args.find(arg => arg.role === "substance")?.quantity).toMatchObject({ value: 30, unit: "mL" });
  }
});

it("keeps an immediate measured dose single after recurring preparation", () => {
  checkDose(parseSig("Mix 1 sachet twice daily in 30 mL water then 5 mL by mouth now"), ["2027-01-04T00:00:00+00:00"], 5, "twice daily");
});

it("respects the declared role of a registered verb taking a measured argument", () => {
  const source = "Blendx 1 sachet twice daily in 30 mL water then 5 mL by mouth at 9 pm";
  const parse = (definesDose: boolean) => parseSig(source, {
    instructionActionMap: {
      blendx: {
        code: "blendx", display: "Blendx", procedural: true, acceptsAmount: true, definesDose,
        semanticClass: "prepare", argumentParser: "mix-substance", realizer: "mix-substance"
      }
    }
  });
  checkDose(parse(false), evening, 35, "twice daily");
  for (const input of views(parse(true))) {
    expect(importCanonicalCourse(input).stages).toHaveLength(2);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 14, unit: "sachet" });
  }
});
