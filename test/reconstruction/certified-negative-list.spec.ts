import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,nextDueDoses,importCanonicalCourse,toFhirR5Dosages} from "../../src";
import {recognize,families} from "../../src/composition/registry";
import {checkBoundedGrammar} from "../../src/composition/bounded";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
const anchor="2027-01-04T00:00:00Z",env={orderedAt:anchor,from:anchor,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:12,eventClock:{NOON:"12:00",HS:"22:00"}};
function chart(s:string){const tokens=tokenize(s);return recognize({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]});}
function week(d:Parameters<typeof nextDueDoses>[0],hour:number){expect(nextDueDoses(d,env).map(Date.parse).filter(x=>x<Date.parse(anchor)+7*86400000)).toEqual(Array.from({length:7},(_,i)=>Date.parse(anchor)+i*86400000+hour*3600000));}
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
it("shares the selected negative operator only with its actual bare original OR daughter; independent administrations keep their owners",()=>{
 for(const s of ["Do not crush or chew. Take 1 tablet at noon.","Take 1 tablet at noon. Do not crush or chew."]){
  const p=chart(s).best(completedUtterance)!.value;const w=p.members.find(m=>m.synsem.valence.instructionCoordinations?.length)!;
  const [crush,chew]=w.synsem.valence.instructionActions!,[edge]=w.synsem.valence.instructionCoordinations!;
  expect([edge.left,edge.right]).toEqual([crush,chew]);expect(edge.left).toBe(crush);expect(edge.right).toBe(chew);
  expect(chew.polaritySource).toBe("shared");expect(edge.coordination).toBe("disjunction");
  const raw=parseSig(s);
  for(const z of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(raw.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale}))]){
    for(const dosage of wires(z)){const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
     const actions=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
     expect(actions.map(a=>a.predicate?.lemma)).toEqual(["crush","chew"]);expect(calculateTotalUnits({...env,dosage}).totalUnits).toBe(7);
     week(dosage,12);}
  }
 }
 for(const s of ["Crush or chew.","Do not crush or take 2 tablets at noon.","Do not crush or if dizzy take 2 tablets.","Do not crush or chew 2 tablets at bedtime."]){
  const p=chart(s).best(completedUtterance)?.value;expect(p?.members.some(m=>m.synsem.valence.instructionActions?.some(a=>a.polaritySource==="shared"))).toBeFalsy();}
});
it("keeps one IF on every repeated original prohibition, not on the nightly capsule; structural work follows list size",()=>{
 const coeff:number[]=[];
 for(const n of [2,4,8,16,32]){
  const list=Array.from({length:n},(_,i)=>i%2?"do not chew":"do not crush").join(", ");
  const text="If dizzy, "+list+". Take 1 capsule at bedtime.";const p=chart(text);coeff.push(p.metrics.binaryAttempts);
  const prog=p.best(completedUtterance)!.value;const guard=prog.members.find(m=>m.synsem.cont.scopedAdministrations?.length)!.synsem.cont.scopedAdministrations![0].condition!;
  expect(guard.targetRanges).toHaveLength(n);expect(new Set(guard.frames).size).toBe(n);
  if(n>16)continue;
  const raw=parseSig(text);
  for(const z of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(raw.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale}))]){
    for(const dosage of wires(z)){const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
     const neg=rows.flatMap(r=>{const g=r.syntax?.instructionGraph;return g?.actions.filter((a,i)=>a.polarity==="negate"&&g.relations?.some(e=>e.kind==="if"&&e.toActionIndex===i))??[];});
     expect(neg.map(a=>a.predicate?.lemma),text).toEqual(Array.from({length:n},(_,i)=>i%2?"chew":"crush"));
     expect(rows.find(r=>r.amounts?.some(a=>a.quantity.value===1))?.predicate).toBeUndefined();
     expect(calculateTotalUnits({...env,dosage}).totalUnits).toBe(7);week(dosage,22);}
  }
 }
 for(let i=1;i<coeff.length;i++)expect(coeff[i]).toBeLessThan(2.4*coeff[i-1]);
 const g=checkBoundedGrammar({lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)});
 expect(g.supported).toBe(true);console.log("negative list joins N2/4/8/16/32",coeff,g.rows.filter(r=>r.id.startsWith("directive-scope.negative-list") && r.pairFactor).map(r=>[r.id,r.pairFactor]));
});

it("only an actual unfilled signed head lends polarity across AND to a bare action, never to an independently measured or guarded one",()=>{
 for(const s of ["Do not crush and chew. Take 1 tablet at noon.","Take 1 tablet at noon. Do not crush and chew."]){
  const p=chart(s).best(completedUtterance)!.value,m=p.members.find(r=>r.synsem.valence.instructionCoordinations?.length)!;
  const [left,right]=m.synsem.valence.instructionActions!,edge=m.synsem.valence.instructionCoordinations![0];
  expect(edge.left).toBe(left);expect(edge.right).toBe(right);expect(edge.coordination).toBe("conjunction");expect(right.polaritySource).toBe("shared");
  const raw=parseSig(s);
  for(const z of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(raw.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale}))])
   for(const dosage of wires(z)){const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate").map(a=>a.predicate?.lemma)).toEqual(["crush","chew"]);
    expect(calculateTotalUnits({...env,dosage}).totalUnits).toBe(7);week(dosage,12);}
 }
 for(const s of ["Do not take 2 tablets and chew.","Do not crush and take 2 tablets at noon.","Do not crush and if dizzy take 2 tablets.",
  "Do not wash both eyes and chew.","Do not crush at noon and chew.","Do not crush, chew."]){
   const p=chart(s).best(completedUtterance)?.value;expect(p?.members.some(m=>m.synsem.valence.instructionActions?.some(a=>a.polaritySource==="shared")),s).toBeFalsy();}
});

it("an overt terminal disjunction can close several preceding bare actions under one actual prohibition but not an independent prescription",()=>{
 const warning="Do not split crush chew or dissolve.",names=["split","crush","chew","dissolve"],rx="Take 1 tablet at noon.";
 for(const source of [warning,warning+" "+rx,rx+" "+warning,"Swallow whole; "+warning,"If dizzy, "+warning+" "+rx]){
  const raw=parseSig(source);expect(raw.meta.leftoverText).toBeFalsy();
  const fullyScoped=source.startsWith("If"),hasRx=source.indexOf(rx)>=0;
  for(const input of wires(raw)){
   const initial=importCanonicalCourse(input);
   for(const c of [initial,...(["en","th"] as const).flatMap(locale=>wires(parseSig(formatSig(initial,"long",{locale,realizationMode:"normalized"}),{locale})).map(w=>importCanonicalCourse(w)))]){
    const rows=c.stages.flatMap(s=>s.administrations),graphs=rows.flatMap(x=>x.syntax?.instructionGraph?[x.syntax.instructionGraph]:[]);
    const negatives=graphs.flatMap(g=>g.actions.filter(a=>a.polarity==="negate"));
    expect(negatives.map(a=>a.predicate.lemma)).toEqual(names);
    if(source.startsWith("Swallow"))expect(graphs.flatMap(g=>g.actions).some(a=>a.predicate.lemma==="swallow"&&a.polarity!=="negate")).toBe(true);
    const guarded=graphs.flatMap(g=>g.relations?.filter(r=>r.kind==="if").map(r=>g.actions[r.toActionIndex!].predicate.lemma)??[]);
    expect(guarded).toEqual(fullyScoped?names:[]);
    if(hasRx){week(c,12);expect(calculateTotalUnits({...env,dosage:c}).totalUnits).toBe(7);expect(rows.find(r=>r.amounts?.length)?.predicate).toBeUndefined();}
    else expect(nextDueDoses(c,env)).toEqual([]);
   }
  }
 }
 for(const s of ["Do not split crush chew.","Split crush chew or dissolve.","Do not split crush or take 2 tablets.","Do not split at noon crush or chew.",
  "Do not split crush or if dizzy take 2 tablets.","Do not split crush or blorz.","Do not split crush or chew 2 tablets."]){
  const p=chart(s).best(completedUtterance)?.value;
  expect(p?.members.some(m=>m.synsem.valence.instructionActions?.some(a=>a.polaritySource==="shared")),s).toBeFalsy();
 }
});

it("joins each implicit edge to its actual two original bare heads and never manufactures punctuation or a length cutoff",()=>{
 const joins:number[]=[];
 for(const n of [2,4,8,16,32,64]){
   const words=Array.from({length:n},(_,i)=>i%2?"crush":"split");
   const s="Do not "+words.join(" ")+" or chew.",p=chart(s),program=p.best(completedUtterance)!.value;
   joins.push(p.metrics.binaryAttempts);
   const val=program.members[0].synsem.valence,actions=val.instructionActions!,edges=val.instructionCoordinations!;
   expect(actions.map(a=>a.predicate.lemma)).toEqual([...words,"chew"]);expect(edges).toHaveLength(n);
   for(let i=0;i<n;i++){
    expect(edges[i].left).toBe(actions[i]);expect(edges[i].right).toBe(actions[i+1]);expect(edges[i].coordination).toBe("disjunction");
    const r=edges[i].sourceRange;expect(s.slice(r.start,r.end)).toBe(i===n-1?"or":"");
    expect(!!edges[i].implicit).toBe(i!==n-1);
   }
   if(joins.length>1)expect(joins[joins.length-1]).toBeLessThanOrEqual(2.5*joins[joins.length-2]);
 }
});

it("keeps the selected nondrug Objects with their own original signed verbs through a comma enumeration and genuine OR",()=>{
 const en="Do not drive, drink alcohol or operate machinery",th="ห้ามขับรถ, ดื่มแอลกอฮอล์ หรือทำงานกับเครื่องจักร",rx="Take 1 tablet at noon.";
 for(const [source,guarded] of [[en+" if dizzy. "+rx,true],[rx+" "+en+" if dizzy.",true],
   [rx+" If dizzy, "+en+".",true],[en.replace(" or ",", or ")+". "+rx,false],[th+". "+rx,false]] as const){
  const raw=parseSig(source);expect(raw.meta.leftoverText).toBeFalsy();
  for(const w of wires(raw)){
   const input=importCanonicalCourse(w),cs=[input,...(["en","th"] as const).flatMap(locale=>wires(parseSig(formatSig(input,"long",{locale,realizationMode:"normalized"}),{locale})).map(q=>importCanonicalCourse(q)))];
   for(const c of cs){
    const rows=c.stages.flatMap(s=>s.administrations),graphs=rows.flatMap(r=>r.syntax?.instructionGraph?[r.syntax.instructionGraph]:[]);
    const neg=graphs.flatMap(g=>g.actions.filter(a=>a.polarity==="negate"));
    expect(neg.map(a=>[a.predicate.lemma,a.args.map(n=>[n.role,n.coding?.code])])).toEqual([
      ["drive",[]],["drink",[["substance","alcohol"]]],["operate",[["object","machinery"]]]]);
    expect(graphs.flatMap(g=>g.relations?.filter(r=>r.kind==="if"&&r.condition?.coding?.code==="404640003").map(r=>g.actions[r.toActionIndex!].predicate.lemma)??[]))
      .toEqual(guarded?["drive","drink","operate"]:[]);
    week(c,12);expect(calculateTotalUnits({...env,dosage:c}).totalUnits).toBe(7);
   }
  }
 }
 // A comma cannot change an independently measured, explicitly qualified
 // or modal command into a signed Substance; an open list needs a true OR.
 for(const s of ["Do not drive, drink alcohol, operate machinery.","Do not drive drink alcohol or operate machinery.","Do not drive, drink alcohol chew or split.",
  "Do not drive, take 2 tablets or operate machinery.","Do not drive, should drink alcohol or operate machinery."]){
   const p=chart(s).best(completedUtterance)?.value;expect(p?.members.some(m=>m.synsem.valence.instructionActions?.some(a=>a.polaritySource==="shared")),s).toBeFalsy();
 }
 const s="Do not split, crush, chew, or dissolve.",p=chart(s).best(completedUtterance)!.value,edges=p.members[0].synsem.valence.instructionCoordinations!;
 expect(edges.map(e=>s.slice(e.sourceRange.start,e.sourceRange.end))).toEqual([",",",",", or"]);
 expect(edges.every(e=>e.coordination==="disjunction")).toBe(true);
});
