import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC" };

function checkEndpoint(source: string, endpoint = "20:00") {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
    const saved = JSON.stringify(input);
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
    expect(members[0].predicate).toBeUndefined();
    const graph = members[0].syntax?.instructionGraph;
    expect(graph?.relations?.some(edge => edge.kind === "if")).toBe(true);
    expect(graph?.actions.some(action => action.args.some(arg =>
      arg.role === "time" && arg.relation === "until" && arg.normalized === endpoint + ":00"))).toBe(true);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(endpoint === "20:00" ? /until (8 PM|20:00)/i : /until (10 PM|22:00)/i);
    expect(en).toMatch(/dizz/i);
    expect(th).toContain("เวียนศีรษะ");
    if (/hold/i.test(source)) expect(th).toContain("งดการให้ยา");
    else expect(th).toContain("ห้าม");
    expect(th).toMatch(new RegExp("จนถึง\\s*(?:เวลา)?\\s*" + endpoint));
    expect(th).not.toMatch(/\b(Hold|if|dizzy|until)\b/i);
    // An end without a date/onset does not establish that every 20:00
    // visit, or every earlier visit for the full recurring course, is held.
    // A false antecedent leaves authored clocks intact. An active or
    // unresolved one cannot authorize an unconditional inventory schedule.
    const evaluate = (dizzy:boolean) => (c:Parameters<typeof evaluateMedicationCondition>[0]) => {
      const q=c.kind==="not"?c.condition:c;expect(q).toMatchObject({kind:"state",finding:{code:"404640003"}});
      return evaluateMedicationCondition(c,q.kind==="state"?{[q.name]:dizzy}:{});
    };
    expect(members[0].conditionTarget).toMatchObject({durationBounded:true,allocationUnresolved:true});
    for(const evaluateCondition of [undefined,evaluate(true)]){
      expect(()=>nextDueDoses(input,{...query,limit:2,evaluateCondition})).toThrowError(expect.objectContaining({code:"condition-allocation-unresolved"}));
      expect(()=>calculateTotalUnits({dosage:input,...query,durationValue:7,durationUnit:FhirPeriodUnit.Day,evaluateCondition})).toThrowError(expect.objectContaining({code:"condition-allocation-unresolved"}));
    }
    expect(nextDueDoses(input, { ...query, limit: 2, evaluateCondition:evaluate(false) })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day, evaluateCondition:evaluate(false) }))
      .toMatchObject({ totalUnits: 14, unit: "tab" });
    expect(JSON.stringify(input)).toBe(saved);
  }
}

it("retains a withholding endpoint without making it the selected dose", () => {
  checkEndpoint("Take 1 tablet at 8 AM and 8 PM. If dizzy, do not take the dose until 8 PM");
  checkEndpoint("Take 1 tablet at 8 AM and 8 PM. If dizzy, do not take the dose until 10 PM", "22:00");
});

it("keeps a postposed condition on the warning and the hour out of the dose", () => {
  checkEndpoint("Take 1 tablet at 8 AM and 8 PM. Hold the dose until 8 PM if dizzy.");
  checkEndpoint("Take 1 tablet at 8 AM and 8 PM. If dizzy, hold the dose until 8 PM.");
});

it("preserves the medication sense of a guarded hold with an implied object", () => {
  checkEndpoint("Take 1 tablet at 8 AM and 8 PM. If dizzy, hold until 8 PM.");
});

it("preserves a Thai endpoint with an explicit time marker", () => {
  checkEndpoint("รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 น. ถ้าเวียนศีรษะ ห้ามรับประทานยาจนถึงเวลา 20:00 น.");
});

it("selects only the evening administration for a conditional prohibition at its clock", () => {
  const parsed = parseSig("Take 1 tablet at 8 AM and 8 PM. If dizzy, do not take the dose at 8 PM");
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    for (const member of members) expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(members[0].predicate).toBeUndefined();
    expect(members[1].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
    expect(members.some(member => member.syntax?.instructionGraph?.actions.some(action =>
      action.polarity === "negate" && action.args.some(arg =>
        arg.role === "time" && arg.relation === "on" && arg.normalized === "20:00:00")))).toBe(true);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เว้นแต่");
  }
});
