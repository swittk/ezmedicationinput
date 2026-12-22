import { expect, it } from "vitest";
import { courseEventMembers } from "./helpers/course-event-members";
import {
  AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, projectCanonicalCourse, toFhirR5Dosages, type ParseOptions
} from "../src";

const onset = "1 tab po bid for 5 days starting on the first day of menstruation";
const end = "1 tab po daily until menstruation starts, then stop";
const next = "Take 2 tablets at noon";
const q = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 5 };
const days = { ...q, durationValue: 5, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const config: ParseOptions = { instructionConceptMap: { "procedure alpha": { role: AdviceArgumentRole.Activity,
  code: "alpha", display: "procedure alpha", coding: { system: "urn:clinical", code: "alpha" } } } };

function* cold(source: string, language: string, opt?: ParseOptions) {
  let p = parseSig(source, opt);
  for (let generation = 0; generation < 2; generation++) {
    const text = formatSig(fresh(p.fhirNext), "long", { locale: language, realizationMode: "roundtrip" });
    p = parseSig(text, opt);
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(fresh(p.fhirNext))])
      yield [text, fresh(wire)] as const;
  }
}

it.each(["en", "th"])("keeps an unknown event on its own medicine through two cold %s generations", language => {
  for (const [source, bounds, amounts] of [
    [onset, "start", [1]], [end, "end", [1]], [onset + ". " + next, "start", [1,2]],
    [next + ". " + onset, "start", [2,1]], [end + ". " + next, "end", [1,2]]
  ] as const) for (const [,wire] of cold(source, language)) {
    const entries = courseEventMembers(importCanonicalCourse(wire).stages);
    expect(entries.map(({a}) => a.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    for (const {a,stage:st} of entries) {
      const b = bounds === "start" ? a.phaseStart ?? st.start : a.phaseEnd ?? st.end;
      if (a.amounts?.[0]?.quantity?.value === 2) {
        expect(b).toBeUndefined();
        expect(a.schedule?.recurrence?.anchors).toContain("NOON");
      } else if (bounds === "start") {
        expect(b).toMatchObject({anchor:"coded-event",contextCode:{coding:[{code:"769564007"}]}});
        expect(a.schedule?.recurrence?.frequency).toBe(2);
      } else {
        expect(b).toMatchObject({anchor:"unresolved",description:"until menstruation starts"});
        expect(a.syntax?.instructionGraph?.actions.some(act=>act.predicate.lemma === "stop")).toBe(true);
      }
    }
    expect(()=>nextDueDoses(wire,q)).toThrow(/requires a treatment-start offset/);
    expect(()=>calculateTotalUnits({dosage:wire,...days})).toThrow(/requires a treatment-start offset/);
  }
});

it.each(["en","th"])("does not lose Need or supply the event for the selected first branch in %s", language => {
  for (const [,wire] of cold("If dizzy, " + onset, language)) {
    const [st] = importCanonicalCourse(wire).stages, [a] = st.administrations;
    expect(a.asNeeded).toBe(true);
    expect(projectCanonicalCourse(importCanonicalCourse(wire)).fhirNext.step![0].component![0].asNeededFor).toMatchObject([{coding:[{ code:"404640003" }]}]);
    expect((a.phaseStart ?? st.start)?.contextCode?.coding?.[0].code).toBe("769564007");
    expect(()=>calculateTotalUnits({dosage:wire,...days})).toThrow(/requires a treatment-start offset/);
  }
  for (const [,wire] of cold(onset + " or " + next, language)) {
    const [one, two] = courseEventMembers(importCanonicalCourse(wire).stages).map(x=>x.a);
    expect([one.amounts?.[0]?.quantity?.value,two.amounts?.[0]?.quantity?.value]).toEqual([1,2]);
    expect(one.choice).toBeDefined();
    expect(two.choice?.groupId).toBe(one.choice!.groupId);
    const pick = (branch: string)=> ({...days, alternativeChoices:{[one.choice!.groupId]:branch}});
    expect(()=>calculateTotalUnits({dosage:wire,...days})).toThrow();
    expect(()=>nextDueDoses(wire,pick(one.choice!.branchId))).toThrow(/requires a treatment-start offset/);
    expect(()=>calculateTotalUnits({dosage:wire,...pick(one.choice!.branchId)})).toThrow(/requires a treatment-start offset/);
    expect(nextDueDoses(wire,pick(two.choice!.branchId))).toEqual([4,5,6,7,8].map(day=>"2027-01-0"+day+"T12:00:00+00:00"));
    expect(calculateTotalUnits({dosage:wire,...pick(two.choice!.branchId)}).totalUnits).toBe(10);
  }
});

it.each(["en","th"])("keeps other registered treatment events and their own event clocks in %s", language => {
  for (const [tail,code,start,occurrence] of [
    ["starting at a dialysis session","108241001",true,"a dialysis session"],
    ["until dialysis","108241001",false,"dialysis"],
    ["until a dialysis session at 09:30","108241001",false,"a dialysis session at 09:30"],
    ["starting at procedure alpha","alpha",true,"procedure alpha"]
  ] as const) for (const [,wire] of cold("1 tablet daily " + tail,language,config)) {
    const [st]=importCanonicalCourse(wire).stages,[a]=st.administrations;
    expect(a.amounts?.[0]?.quantity?.value).toBe(1);
    const b = start ? a.phaseStart ?? st.start : a.phaseEnd ?? st.end;
    expect(b).toMatchObject({anchor:"coded-event",contextCode:{text:occurrence,coding:[{code}]}});
    expect(a.schedule?.recurrence?.clocks).toBeUndefined();
    expect(()=>calculateTotalUnits({dosage:wire,...days})).toThrow(/requires a treatment-start offset/);
  }
});

it("renders the current edited event and does not reattach the obsolete source or invent a date", () => {
  const w = fresh(parseSig(onset).fhirNext);
  w.step![0].start = { text:"starting on dialysis", contextCode: { text:"dialysis",
    coding:[{ system:"http://snomed.info/sct",code:"108241001" }] } };
  for (const locale of ["en","th"]) {
    const text = formatSig(w,"long",{locale,realizationMode:"roundtrip"});
    expect(text).not.toMatch(/menstruation|ประจำเดือน/u);
    const cold = parseSig(text);
    for (const view of [cold.meta.canonical.course!,cold.fhir,cold.fhirNext,toFhirR5Dosages(fresh(cold.fhirNext))]) {
      const [st]=importCanonicalCourse(fresh(view)).stages,[a]=st.administrations;
      expect((a.phaseStart ?? st.start)?.contextCode?.coding?.[0]?.code).toBe("108241001");
      expect(()=>calculateTotalUnits({dosage:view,...days})).toThrow(/requires a treatment-start offset/);
    }
  }
});

it.each(["until January 7, 2027", "until 08:00", "until menstruation", "until menstruation starts, then stop"])(
  "does not certify an independently edited relative end as the originally selected event: %s", edited => {
    const current = fresh(parseSig(end).fhirNext);
    const interval = current.step![0].component![0].modifierExtension!.find(x=>x.url.endsWith("component-phase-origin"))!;
    interval.extension!.find(x=>x.url==="end")!.extension!.find(x=>x.url==="text")!.valueString=edited;
    const r5 = fresh(toFhirR5Dosages(current));
    const r6 = fresh(projectCanonicalCourse(importCanonicalCourse(r5)).fhirNext);
    for (const dose of [current, importCanonicalCourse(fresh(current)), r5, r6]) {
      const [stage]=importCanonicalCourse(dose).stages;
      expect(stage.administrations[0].phaseEnd).toMatchObject({anchor:"unresolved",description:edited});
      expect(()=>calculateTotalUnits({dosage:dose,...days})).toThrow(/requires a treatment-start offset/);
      const text = formatSig(dose,"long",{locale:"en",realizationMode:"roundtrip"});
      expect(text).toContain("End timing requires review: " + edited);
      expect(text).not.toMatch(/once daily until/iu);
    }
  });

it("does not promote a changed external event translation to a literal date", () => {
  const input = fresh(parseSig(onset).fhirNext);
  const translation = input.step![0].start!.contextCode!._text!.extension![0].extension!;
  translation.find(x => x.url === "content")!.valueString = "January 7, 2027";
  for (const wire of [input, fresh(toFhirR5Dosages(input)), importCanonicalCourse(fresh(input))]) {
    const [stage] = importCanonicalCourse(wire).stages;
    expect(stage.start?.contextCode?.coding?.[0]?.code).toBe("769564007");
    expect(()=>calculateTotalUnits({dosage:wire,...days})).toThrow(/requires a treatment-start offset/);
    const text = formatSig(wire, "long", {locale:"th",realizationMode:"roundtrip"});
    expect(text).toContain("ต้องตรวจสอบช่วงเวลา");
    expect(text).not.toMatch(/วันละครั้งตั้งแต่ January|วันละ 2 ครั้งตั้งแต่ January/u);
  }
});

it("does not reuse a qualified source label after an independent change of its event coding", () => {
  const input = fresh(parseSig("1 tablet daily starting at a dialysis session").fhirNext);
  const code = input.step![0].start!.contextCode!.coding![0];
  code.code = "769564007";
  const wire = fresh(toFhirR5Dosages(input));
  for (const view of [input, wire, projectCanonicalCourse(importCanonicalCourse(wire)).fhirNext]) {
    const [stage] = importCanonicalCourse(view).stages;
    expect(stage.start?.contextCode?.coding?.[0]?.code).toBe("769564007");
    expect(()=>calculateTotalUnits({dosage:view,...days})).toThrow(/requires a treatment-start offset/);
    expect(formatSig(view,"long",{locale:"en",realizationMode:"roundtrip"})).toContain("Timing requires review");
  }
});

it("keeps stage-level safety outside the locally rendered event", () => {
  const input = fresh(parseSig(onset).fhirNext);
  input.step![0].safety = {ifExceeded:"Contact the clinic"};
  const text = formatSig(input,"long",{locale:"en",realizationMode:"roundtrip"});
  expect(text).toContain("first day of menstruation");
  expect(text).toContain("Contact the clinic");
  expect(()=>calculateTotalUnits({dosage:input,...days})).toThrow(/requires a treatment-start offset/);
});
