import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
import type {ParseOptions} from "../../src/types";
const d="2027-01-04T00:00:00Z",env={orderedAt:d,from:d,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,eventClock:{NOON:"12:00"}};
const chart=(text:string)=>{const tokens=tokenize(text);return recognize.withSourceCertificate({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]});};
function wires(s:string,locale?:ParseOptions["locale"]){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(x=>structuredClone(x));}
it.each(["Instill 1 drop into left eye at noon, not into right eye.","Instill 1 drop into left eye, not into right eye, at noon.",
 "Instill 1 drop into left eye at noon and not into right eye."])("the omitted governor borrows only the original predicate, never the dose, site or clock: %s",s=>{
 const parsed=chart(s);expect(parsed.sourceCertificate?.supported).toBe(true);
 const m=parsed.best(completedUtterance)!.value.members[0],positive=m.administration!.owner!,v=m.synsem.valence,negative=v.instructionOnlyActions![0];
 expect(negative.predicate).toBe(positive.predicate);expect(negative).not.toBe(positive);expect(m.administration!.quantity.actionBinding!.frame).toBe(positive);
 expect(v.site!.actionOwner).toBe(positive);expect(v.instructionCoordinations!.some(e=>e.left===positive&&e.right===negative)).toBe(true);
 expect(negative.args.map(a=>a.role)).toEqual(["site"]);expect(s.slice(negative.span.start,negative.span.end)).toBe("not into right eye");
 const range=negative.args[0].span!;expect(s.slice(range.start,range.end)).toBe("right eye");
 function check(w:ReturnType<typeof wires>[number],l:string){const rows=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
  const drugs=rows.filter(a=>a.amounts?.some(x=>x.quantity?.value));expect(drugs.map(a=>a.target?.coding?.[0]?.code),l).toEqual(["1290031003"]);
  expect(drugs.flatMap(a=>a.amounts!.map(x=>x.quantity.value)),l).toEqual([1]);
  const negatives=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
  expect(negatives,l).toMatchObject([{predicate:{lemma:"instill"},args:[{role:"site",relation:"into",coding:{code:"1290032005"}}]}]);
  expect(negatives.flatMap(n=>n.args).some(a=>a.quantity||a.role==="time"),l).toBe(false);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits,l).toBe(7);
  expect(nextDueDoses(w,{...env,limit:2}).map(t=>new Date(t).getUTCHours()),l).toEqual([12,12]);}
 for(const w of wires(s)){check(w,s);for(const locale of ["en","th"] as const){const l=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const fresh of wires(l,locale))check(fresh,l);}}
});
it("keeps an original spatial relationship distinct from the excluded interior of that same landmark",()=>{
 const s="Apply 1 g around wound, not into wound, once daily.";
 for(const w of wires(s))for(const text of [s,...(["en","th"] as const).map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))])for(const f of wires(text)){
 const rows=importCanonicalCourse(f).stages.flatMap(st=>st.administrations);
 const a=rows.find(a=>a.amounts?.some(x=>x.quantity.value===1))!;expect(a.siteSpatialRelation?.relationCoding?.code,text).toBe("355648006");
 expect(rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).some(a=>a.polarity==="negate"&&a.args.some(x=>x.role==="site"&&x.relation==="into"&&x.normalized==="wound")),text).toBe(true);
 expect(calculateTotalUnits({...env,dosage:f}).totalUnits,text).toBe(7);}
});
it("declines a missing original predicate/site, foreign head, nonlocative argument, disjunction and negated governor",()=>{
 for(const s of ["Take 1 tablet daily, not into wound.","Apply 1 g twice daily, not into wound.","Do not apply 1 g around wound, not into eyes.",
 "Apply 1 g to skin, not twice daily.","Apply 1 g to skin. Not into eyes.","Apply 1 g to skin, do not wash eyes.","Apply 1 g to skin or not into eyes."]){
 const p=chart(s).best(completedUtterance)?.value;
 expect(p?.members.some(m=>!!m.administration?.owner&&m.synsem.valence.instructionOnlyActions?.some(n=>n.predicate===m.administration!.owner!.predicate)),s).toBeFalsy();}
});
it("source-certified contrasts grow with independent original prescriptions rather than crossing anatomical ownership",()=>{
 const samples:number[]=[];for(const n of [1,2,4,8,16]){const s=Array.from({length:n},()=>"Instill 1 drop into left eye, not into right eye, at noon.").join(" ");
 const ch=chart(s),result=ch.best(completedUtterance)!;expect(ch.sourceCertificate?.supported).toBe(true);
 expect(result.value.members.filter(m=>m.administration?.owner).length).toBe(n);samples.push(ch.metrics.binaryAttempts);}
 for(let i=1;i<samples.length;i++)expect(samples[i]).toBeLessThan(samples[i-1]*2.5);
 console.log("separate locative exclusions N1/2/4/8/16",samples);
});

it.each(["Instill into left eye, not into right eye, at noon.","Instill into left eye at noon, not into right eye."])(
 "an unquantified original treatment retains its own clock and borrows only its predicate for an excluded site: %s",s=>{
 const ch=chart(s),m=ch.best(completedUtterance)!.value.members[0],owner=m.selectedAction!.frame;
 expect(ch.sourceCertificate?.supported).toBe(true);expect(m.administration).toBeUndefined();
 const val=m.synsem.valence,neg=val.instructionOnlyActions![0];expect(neg.predicate).toBe(owner.predicate);
 expect(val.site!.actionOwner).toBe(owner);
 expect(val.temporal?.constraints?.every(t=>t.owner===owner&&t.selectedScope==="administration")).toBe(true);
 expect(neg.args.map(a=>a.role)).toEqual(["site"]);
 for(const w of wires(s))for(const [text,locale] of [[s,undefined],...(["en","th"] as const).map(l=>[formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l] as const)] as const){
  for(const f of wires(text!,locale as ParseOptions["locale"])){const rows=importCanonicalCourse(f).stages.flatMap(st=>st.administrations);
   expect(rows.flatMap(a=>a.amounts??[]),text).toHaveLength(0);
   const left=rows.find(a=>a.target?.coding?.some(c=>c.code==="1290031003"));
   expect(left?.method?.coding?.length,text).toBeGreaterThan(0);expect(left?.schedule?.recurrence?.anchors,text).toEqual(["NOON"]);
   const negatives=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
   expect(negatives,text).toMatchObject([{predicate:{lemma:"instill"},args:[{role:"site",relation:"into",coding:{code:"1290032005"}}]}]);
   try{const units=calculateTotalUnits({...env,dosage:f}).totalUnits;throw Error("unexpected supplied "+units);}
   catch(e){expect((e as {code:string}).code,text).toBe("missing-dose");}
  }
 }
});
