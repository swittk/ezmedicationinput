import { expect, it } from "vitest";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { evaluateMedicationCondition, calculateTotalUnits, formatSig, getInstructionActionLocaleAdapter, hasUntranslatedText,
  importCanonicalCourse, nextDueDoses, parseSig, parseSigAsync, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

type Leaf={code?:string;aspect?:string};
function clinicalTriggers(m:ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"][number]):Leaf[] {
 const c=m.predicate;
 if(c){
   const leaves=c.kind==="any"?c.conditions:[c];
   return leaves.map(n=>{expect(n.kind).toBe("state");return n.kind==="state"?{code:n.finding?.code,aspect:n.wording?.aspect}:{};});
 }
 // A true patient-driven indication is also a valid reading of a dose
 // without a stated cadence. It cannot replace two alternative findings
 // with one conjunction or silently discard the authored qualification.
 expect(m.asNeeded).toBe(true);
 return (m.syntax?.prn?.reasons??[]).map(r=>{
   const arg=r.predicate;
   expect(arg&&"operator" in arg).not.toBe(true);
   return {code:r.coding?.code??(arg&&"role" in arg?arg.coding?.code:undefined),aspect:arg&&"role" in arg?arg.aspect:undefined};
 });
}
function semanticReadings(v:ReturnType<typeof views>[number]){
 return clinicalTriggers(importCanonicalCourse(v).stages[0].administrations[0]).map(x=>(x.aspect??"")+":"+x.code).join("|");
}
const nauseated="422587007",fever="386661006",pain="22253000";
it.each([
  ["If nausea persists take 1 tablet",["persists:"+nauseated]],
  ["Take 1 tablet if nausea worsens",["worsens:"+nauseated]],
  ["If fever develops take 1 tablet",[":"+fever]],
  ["Take 1 tablet if you have a fever",[":"+fever]],
  ["Take 1 tablet if nausea persists or fever develops",["persists:"+nauseated+"|:"+fever]],
  ["Take 1 tablet if nausea persists or fever",["persists:"+nauseated+"|:"+fever]],
  ["Take 1 tablet if fever or nausea persists",[":"+fever+"|persists:"+nauseated,"persists:"+fever+"|persists:"+nauseated]],
  ["ถ้ายังมีไข้กิน 1 เม็ด",["persists:"+fever]],
  ["กิน 1 เม็ด ถ้าปวดมากขึ้น",["worsens:"+pain]],
  ["Take 1 tablet if fever",[":"+fever]],
  ["Take 1 tablet when fever develops",[":"+fever]]
] as const)("retains the selected condition and never invents a standing clock in %s",(source,allowed)=>{
 for(const v of views(parseSig(source))){
   const chosen=semanticReadings(v);expect(allowed).toContain(chosen);
   for(const locale of ["en","th"] as const){
     const label=formatSig(v,"long",{locale,realizationMode:"normalized"}),cold=parseSig(label,{locale});
     for(const w of [v,...views(cold)]){
       expect(semanticReadings(w)).toBe(chosen);
       expect(importCanonicalCourse(w).stages[0].administrations[0].amounts?.[0].quantity?.value).toBe(1);
       expect(nextDueDoses(w,query)).toEqual([]);
       expect(()=>calculateTotalUnits({...query,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
     }
   }
 }
});

it.each([["Zorbix develops","Zorbix develops"], ["nausea persists despite rest","despite rest"], ["fever develops rapidly","rapidly"]])(
  "does not turn an unresolved qualifier into a translated finding alone for %s", (reason, unresolved) => {
    const p=parseSig("Take 1 tablet at noon if "+reason);
    for(const v of [...views(p),p.fhir]){
      // A known finding may be translated. The unclassified qualification
      // must stay visible and a matching bare finding must NEVER release it.
      expect(formatSig(v,"long",{locale:"th",realizationMode:"normalized"})).toContain(unresolved);
      expect(hasUntranslatedText(v,"th")).toBe(true);
      for(const locale of ["en","th"] as const){
        const cold=parseSig(formatSig(v,"long",{locale,realizationMode:"normalized"}),{locale});
        for(const wire of [v,...views(cold),cold.fhir]){
          const dosage=importCanonicalCourse(wire);
          expect(nextDueDoses(dosage,{...query,evaluateCondition:()=>true})).toEqual([]);
          expect(()=>calculateTotalUnits({...query,dosage,evaluateCondition:()=>true})).toThrowError(expect.objectContaining({code:"timing-required"}));
        }
      }
    }
  });

it.each([
 ["Take 1 tablet at noon if pain resolves.","resolution:pain"],
 ["กิน 1 เม็ด ตอนเที่ยง ถ้าปวดหาย","resolution:pain"],
 ["Take 1 tablet at noon if severe pain resolves.","resolution:severe pain"],
 ["Take 1 tablet at noon if pain improves.","improvement:pain"]
])("requires the actual observed transition rather than just presence or absence of its subject: %s",(source,key)=>{
 const p=parseSig(source),original=[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
 const check=(w:typeof original[number])=>{
  const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(a=>a.amounts?.[0]?.quantity?.value)).toEqual([1]);
  expect(m[0].predicate).toMatchObject({kind:"state",name:key,expected:true,wording:{role:"condition",components:expect.arrayContaining([expect.objectContaining({role:"head",coding:{system:"http://snomed.info/sct",code:"22253000",display:"Pain"}})])}});
  expect(m[0].asNeeded).not.toBe(true);
  for(const facts of [{pain:true},{pain:false},{[key]:false},{[key]:true}] as Record<string,boolean>[]){
   const visits=nextDueDoses(w,{...query,limit:1,evaluateCondition:p=>evaluateMedicationCondition(p,facts)});
   expect(visits.map(t=>t.slice(11,16))).toEqual(facts[key]===true?["12:00"]:[]);
  }
 };
 for(const wire of original){check(wire);for(const locale of ["en","th"]){
   const reopened=parseSig(formatSig(wire,"long",{locale,realizationMode:"normalized"}),{locale});
   for(const v of [reopened.meta.canonical.course!,reopened.fhir,reopened.fhirNext,toFhirR5Dosages(reopened.fhirNext)])check(v);
 }}
});

it("uses the selected locale's persistence form while retaining the ordered rate", () => {
  const th = getInstructionActionLocaleAdapter("th");
  try {
    registerInstructionActionLocaleAdapter({ ...th,
      renderConditionBody(base, form, persists) {
        return persists ? "ยังคง" + (form ?? base) : th.renderConditionBody(base, form, persists);
      } });
    const p = parseSig("If nausea persists infuse saline at 100 mL/hr over 2 hours");
    for (const v of views(p)) {
      const m = importCanonicalCourse(v).stages[0].administrations[0];
      expect(m.asNeeded).toBe(true);
      expect(m.amounts).toMatchObject([{ rate: { value: 100, unit: "mL/h" } }]);
      expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("ยังคงคลื่นไส้");
      expect(nextDueDoses(v, query)).toEqual([]);
    }
  } finally { registerInstructionActionLocaleAdapter(th); }
});

it("retains a clinic's complete registered translation in both resolution paths", async () => {
  const source = "Take 1 tablet if Zorbix persists";
  const options = { symptomMap: { "zorbix persists": { text: "Zorbix persists",
    coding: { system: "urn:clinic", code: "zp" }, i18n: { th: "อาการพิเศษยังอยู่" } } } };
  for (const parsed of [parseSig(source, options), await parseSigAsync(source, options)]) {
    for (const v of views(parsed)) {
      expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("อาการพิเศษยังอยู่");
      const m=importCanonicalCourse(v).stages[0].administrations[0];
      expect(m.predicate?.kind==="state"?m.predicate.finding:m.syntax?.prn?.reasons?.[0]?.coding).toMatchObject({system:"urn:clinic",code:"zp"});
      expect(m.amounts?.[0]?.quantity?.value).toBe(1);
    }
  }
});

it("retains the selected scope of the finite aspect in both synchronous and asynchronous views",async()=>{
 const source="Take 1 tablet if fever or nausea persists";
 const allowed=[":"+fever+"|persists:"+nauseated,"persists:"+fever+"|persists:"+nauseated];
 const initial=parseSig(source),chosen=semanticReadings(views(initial)[0]);expect(allowed).toContain(chosen);
 for(const parsed of [initial,await parseSigAsync(source)])for(const v of views(parsed)){
   expect(semanticReadings(v)).toBe(chosen);
   for(const locale of ["en","th"] as const)for(const w of views(parseSig(formatSig(v,"long",{locale,realizationMode:"normalized"}),{locale})))expect(semanticReadings(w)).toBe(chosen);
 }
});

type StateExpectation={code:string;graded?:true;location?:string};
const hardPain:StateExpectation={code:pain,graded:true},hardVomiting:StateExpectation={code:"422400008",graded:true};
type WordingCase={source:string;op?:"any"|"all";leaves?:StateExpectation[];unresolved?:string};
it.each<WordingCase>([
  {source:"Take 1 tablet if you have severe pain",leaves:[hardPain]},
  {source:"If you develop severe vomiting, take 1 tablet",leaves:[hardVomiting]},
  {source:"Take 1 tablet when you have severe pain",leaves:[hardPain]},
  {source:"Take 1 tablet if you are experiencing pain in the left knee",leaves:[{code:"22253000:363698007=82169009",location:"82169009"}]},
  {source:"Take 1 tablet if you have Koryl",unresolved:"Koryl"},
  {source:"Take 1 tablet if Koryl occurs",unresolved:"Koryl occurs"},
  {source:"Take 1 tablet if you have severe pain or headache",op:"any",leaves:[hardPain,{code:"25064002"}]},
  {source:"Take 1 tablet if there is severe pain and fever",op:"all",leaves:[hardPain,{code:fever}]},
  {source:"กิน 1 เม็ด ถ้ามีอาการวูบรุนแรง",unresolved:"วูบรุนแรง"},
  {source:"ถ้าเกิดอาการวูบรุนแรง กิน 1 เม็ด",unresolved:"วูบรุนแรง"}
])("retains the explicit tablet and the complete finite condition in $source", ({source,op,leaves,unresolved})=>{
 for(const v of views(parseSig(source)))for(const locale of ["en","th"] as const){
   const label=formatSig(v,"long",{locale,realizationMode:"normalized"});
   if(unresolved)expect(label.toLowerCase()).toContain(unresolved.toLowerCase());
   for(const w of [v,...views(parseSig(label,{locale}))]){
    const m=importCanonicalCourse(w).stages[0].administrations.find(a=>a.amounts?.some(d=>d.quantity?.value===1));expect(m).toBeDefined();
    if(leaves){
      const c=m!.predicate;expect(c?.kind).toBe(op??"state");
      const selected=c?.kind==="any"||c?.kind==="all"?c.conditions:[c];
      expect(selected.map(x=>{
       if(x?.kind!=="state")return null;const parts=x.wording?.components??[];
       const location=parts.find(k=>k.role==="qualifier"&&k.coding?.code)?.coding?.code;
       if(location)expect(parts.find(k=>k.role==="head")?.coding?.code).toBe(pain);
       return {code:x.finding?.code,...(location?{location}:{}),...(parts.some(k=>k.role==="qualifier"&&!k.coding)?{graded:true}:{})};
      })).toEqual(leaves);
    }
    expect(nextDueDoses(w,{...query,evaluateCondition:()=>true})).toEqual([]);
    expect(()=>calculateTotalUnits({...query,dosage:w,evaluateCondition:()=>true})).toThrowError(expect.objectContaining({code:"timing-required"}));
   }
 }
});
it.each(["severe pain","pain at the left knee","pain behind the ear","Koryl"])(
  "retains the nominal's actual qualification without inventing a finite form for %s",reason=>{
   for(const w of views(parseSig("Take 1 tablet if "+reason))){
    const label=formatSig(w,"long",{locale:"en",realizationMode:"normalized"});
    if(reason==="pain at the left knee"){
     const current=importCanonicalCourse(w).stages[0].administrations[0].predicate;
     expect(current).toMatchObject({kind:"state",expected:true,finding:{code:"22253000:363698007=82169009"}});
     for(const locale of ["en","th"] as const)for(const cold of views(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale}))){
      const m=importCanonicalCourse(cold).stages[0].administrations[0];
      expect(m.predicate).toMatchObject({kind:"state",name:current?.kind==="state"?current.name:undefined,finding:{code:"22253000:363698007=82169009"},wording:{components:[{role:"head",coding:{code:pain}},{role:"qualifier",coding:{code:"82169009"}}]}});
      expect(m.amounts?.[0]?.quantity.value).toBe(1);expect(nextDueDoses(cold,{...query,evaluateCondition:()=>true})).toEqual([]);
     }
    }else expect(label.toLowerCase()).toContain(reason.toLowerCase());
    if(reason==="severe pain"){const c=importCanonicalCourse(w).stages[0].administrations[0].predicate;expect(c?.kind==="state"&&c.wording?.components?.some(x=>x.role==="qualifier")).toBe(true);}
    expect(nextDueDoses(w,{...query,evaluateCondition:()=>true})).toEqual([]);
   }
  });
it("uses a registered state form for an opaque predicate without adding terminology or translation", async () => {
  const base = getAdviceLocaleAdapter("en"), locale = "qv-opaque-prn-state";
  registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: {
    ...base.medicationConditions!, stateLeads: [/^observed\s+/iu]
  } });
  const reason = "observed severe Koryl", source = "Take 1 tablet if " + reason;
  for (const parsed of [parseSig(source, { locale }), await parseSigAsync(source, { locale })]) {
    for (const v of views(parsed)) {
      const item = importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons?.[0];
      expect(item?.predicate).toMatchObject({ role: "condition", text: reason,
        span: { start: source.indexOf(reason), end: source.length } });
      const selected = item?.predicate;
      expect(selected && "role" in selected ? selected.coding : undefined).toBeUndefined();
      expect(item?.coding).toBeUndefined();
      expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("as needed if " + reason);
      expect(hasUntranslatedText(v, "th")).toBe(true);
    }
  }
});

import { buildConditionExtension } from "../src/instruction-graph-fhir";
import { PRN_PREDICATE_EXTENSION_URL } from "../src/fhir";
import { AdviceArgumentRole, type CanonicalInstructionCondition, type FhirR6CodeableConcept } from "../src/types";

type NominalPrnLeaf = Extract<CanonicalInstructionCondition, { role: AdviceArgumentRole }>;
function nominalLeaf(p: ReturnType<typeof parseSig>): NominalPrnLeaf {
  const selected = p.meta.canonical.course!.stages[0].administrations[0].syntax?.prn?.reasons?.[0]?.predicate;
  expect(selected).toMatchObject({ role: AdviceArgumentRole.Condition });
  if (!selected || "operator" in selected) throw new Error("Expected the selected positive finding leaf");
  return selected;
}
function editedNominalWire(concept: FhirR6CodeableConcept, predicate: NominalPrnLeaf): void {
  const node = concept.extension?.find(field => field.url === PRN_PREDICATE_EXTENSION_URL);
  const nominal = node?.extension?.find(field => field.url === "nominalWording");
  expect(nominal).toBeDefined();
  if (!node || !nominal) throw new Error("Expected the selected nominal proof on the exported predicate");
  node.extension = [...buildConditionExtension(predicate).extension!, nominal];
  expect(nominal.extension?.find(field => field.url === "condition")?.extension?.find(field => field.url === "coding")?.valueCoding?.code)
    .toBe("22253000");
}

it("retains nominal WHEN wording and its complete selected predicate through fresh exports", () => {
  const p = parseSig("กิน 1 เม็ด เมื่อมีอาการปวด");
  for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext,
    structuredClone(toFhirR5Dosages(p.fhirNext))]) {
    const row = importCanonicalCourse(value).stages[0].administrations[0];
    const reason = row.syntax?.prn?.reasons?.[0];
    expect(reason).toMatchObject({ text: "มีอาการปวด", coding: { code: "22253000" },
      predicate: { role: AdviceArgumentRole.Condition, text: "มีอาการปวด", coding: { code: "22253000" } },
      nominalWording: { text: "มีอาการปวด", predicate: { text: "มีอาการปวด", coding: { code: "22253000" } } } });
    expect(row.asNeeded).toBe(true);
    expect(row.predicate).toBeUndefined();
    expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Take 1 tablet orally as needed for pain.");
    expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("รับประทานครั้งละ 1 เม็ด ใช้เมื่อมีอาการปวด.");
    expect(nextDueDoses(value, query)).toEqual([]);
  }
});

it("uses the clinic's nominal for a true PRN and its finite wording for a clinical condition",()=>{
 const options={symptomMap:{zorbix:{text:"Zorbix",coding:{system:"urn:clinic",code:"zorbix"},i18n:{en:"the clinic symptom",th:"อาการเฉพาะ"},conditionI18n:{en:"the clinic symptom is present",th:"มีอาการเฉพาะ"}}}};
 for(const [source,nominal] of [["Take 1 tablet when the patient has Zorbix",false],["Take 1 tablet as needed for Zorbix",true]] as const){
  for(const v of views(parseSig(source,options))){
   const m=importCanonicalCourse(v).stages[0].administrations[0];
   if(nominal){expect(m.asNeeded).toBe(true);expect(m.syntax?.prn?.reasons?.[0]?.coding?.code).toBe("zorbix");}
   else expect(m.predicate).toMatchObject({kind:"state",finding:{system:"urn:clinic",code:"zorbix"}});
   for(const locale of ["en","th"] as const){
    const label=formatSig(v,"long",{locale,realizationMode:"normalized"});
    expect(label).toContain((nominal?options.symptomMap.zorbix.i18n:options.symptomMap.zorbix.conditionI18n)[locale]);
    for(const x of views(parseSig(label,{...options,locale}))){
      const cold=importCanonicalCourse(x).stages[0].administrations[0];expect(cold.amounts?.[0]?.quantity?.value).toBe(1);
      expect(nominal?cold.syntax?.prn?.reasons?.[0]?.coding?.code:cold.predicate?.kind==="state"&&cold.predicate.finding?.code).toBe("zorbix");
    }
   }
  }
 }
});

it.each(["qualification", "finding"] as const)(
  "retires selected nominal wording after a current predicate %s edit in native and detached wires", change => {
    const p = parseSig("รับประทาน 1 เม็ด เมื่อมีอาการปวด");
    const original = nominalLeaf(p);
    const predicate: NominalPrnLeaf = change === "qualification" ? { ...original, aspect: "persists" } : {
      role: AdviceArgumentRole.Condition, text: "มีไข้", normalized: "Fever",
      coding: { system: "http://snomed.info/sct", code: "386661006", display: "Fever" },
      codings: [{ system: "http://snomed.info/sct", code: "386661006", display: "Fever" }],
      i18n: { th: "มีไข้", en: "fever" }, span: original.span
    };
    const r5 = structuredClone(toFhirR5Dosages(p.fhirNext));
    const r6 = structuredClone(p.fhirNext);
    editedNominalWire(r5[0].asNeededFor![0], predicate);
    editedNominalWire(r6.step![0].component![0].asNeededFor![0], predicate);
    const course = p.meta.canonical.course!;
    const reason = course.stages[0].administrations[0].syntax!.prn!.reasons![0];
    reason.predicate = predicate;
    expect(reason.nominalWording?.predicate.coding?.code).toBe("22253000");
    expect(reason.nominalWording?.predicate.aspect).toBeUndefined();
    for (const value of [course, r5, r6]) {
      const row = importCanonicalCourse(value).stages[0].administrations[0];
      expect(row.asNeeded).toBe(true);
      expect(row.predicate).toBeUndefined();
      expect(row.syntax?.prn?.reasons?.[0]?.predicate).toMatchObject(change === "qualification"
        ? { coding: { code: "22253000" }, aspect: "persists" } : { coding: { code: "386661006" }, text: "มีไข้" });
      for (const mode of [undefined, "normalized"] as const) {
        const en = formatSig(value, "long", { locale: "en", realizationMode: mode });
        expect(en).toContain(change === "qualification" ? "as needed if pain persists" : "as needed if fever");
        expect(en).not.toContain("as needed for pain");
        expect(formatSig(value, "long", { locale: "th", realizationMode: mode }))
          .toContain(change === "qualification" ? "ยังปวด" : "มีไข้");
      }
      expect(nextDueDoses(value, query)).toEqual([]);
    }
  });
