import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDoses,
  parseSig, formatSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

function dailyDose(source: string, time: string, totalUnits: number, unit: string) {
  for (const input of views(parseSig(source))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const mix = member.syntax!.instructionGraph!.actions[0];
    expect(mix.predicate.lemma).toBe("mix");
    expect(mix.args.find(a => a.role === "time")?.text).toBe(time);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits, unit });
  }
}

it("keeps either placement of the mixing cadence distinct from the following oral dose", () => {
  dailyDose("Mix 1 sachet twice daily in 30 mL water then 5 mL by mouth daily", "twice daily", 35, "mL");
  dailyDose("Mix 1 sachet in 30 mL water twice daily then 5 mL by mouth daily", "twice daily", 35, "mL");
});

it("keeps the explicit intranasal route and its daily puff count after a twice-daily preparation", () => {
  dailyDose("Mix 1 sachet twice daily in 30 mL water then 2 puffs IN daily", "twice daily", 14, "puff");
});

it("keeps the Thai preparation time on the Mix instruction and the later time on the dose", () => {
  dailyDose("ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร แล้ว 5 มิลลิลิตร วันละครั้ง", "วันละ 2 ครั้ง", 35, "mL");
});

it("does not turn an explicit Repeat into a new bare daily administration", () => {
  const source = "Mix 1 sachet twice daily in 30 mL water then repeat 5 mL daily";
  for (const w of views(parseSig(source))) {
    const labels=["en","th"].map(locale=>parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale}).fhirNext);
    for(const input of [structuredClone(w),...labels]){
      const rows=importCanonicalCourse(input).stages.flatMap(s=>s.administrations);
      expect(rows.flatMap(a=>a.amounts??[])).toEqual([]);
      const frames=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
      const repeat=frames.find(f=>f.predicate.lemma==="repeat");
      expect(repeat?.args.find(a=>a.role==="amount")?.quantity).toMatchObject({value:5,unit:"mL"});
      expect(repeat?.args.some(a=>a.role==="time")).toBe(true);
      expect(nextDueDoses(input,{...query,limit:2})).toEqual([]);
    }
  }
});

it("keeps morning before meals as one daily pre-breakfast event following a choice of sites", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({
    ...original,
    applyPositiveModality(text, frame, modality) {
      return original.applyPositiveModality(text, frame, modality);
    }
  });
  try {
    const result = parseSig("Pour 2 mL into the palm, apply to the wound after use or apply to the scalp before use, " +
      "use in the morning before meals", { locale: "en" });
    for (const view of views(result)) {
      const members = importCanonicalCourse(structuredClone(view)).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(4);
      expect(members[1].choice?.groupId).toBeTruthy();
      expect(members[2].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[2].choice?.branchId).not.toBe(members[1].choice?.branchId);
      expect(members[3].choice).toBeUndefined();
      expect(members[3].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", anchors: ["ACM"]
      });
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps each site's activity on that application when a registered adapter renders the preparation", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({
    ...original,
    bodySiteObject(features) {
      return original.bodySiteObject!(features);
    }
  });
  try {
    const target = (text: string) => ({ text, coding: { system: "urn:example:site", code: text, display: text } });
    const parsed = parseSig("Pour 2 mL into the palm, mix with water, then rinse with water and " +
      "apply to the wound after use and apply to the scalp before use. Use in the morning.", {
      locale: "en", siteCodeMap: { wound: target("wound"), scalp: target("scalp") }
    });
    for (const view of views(parsed)) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
      expect(rows.map(r => r.target?.text)).toEqual([undefined, "wound", "scalp", undefined]);
      expect(rows.map(r => r.schedule?.recurrence?.activityTiming?.map(t => t.relation)))
        .toEqual([undefined, ["after"], ["before"], undefined]);
      expect(rows[3].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});
