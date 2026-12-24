import{expect,it}from"vitest";
import{parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDosesDetailed}from"../../src";
const d={orderedAt:"2027-01-04T00:00Z",from:"2027-01-04T00:00Z",timeZone:"UTC",limit:2};
function wires(source:string,locale="en"){const p=parseSig(source,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function check(w:any,code:string|undefined,quantity:number){
 const a=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),negative=a.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).find(x=>x.polarity==="negate");
 expect(negative?.args.find(x=>x.role==="route")?.coding?.code).toBe(code);
 expect(negative?.args.find(x=>x.role==="amount")?.quantity?.value).toBe(quantity);
 expect(a.flatMap(x=>x.amounts??[]).map(x=>x.quantity.value)).toEqual([2]);
 expect(nextDueDosesDetailed(w,d).map(x=>[x.time.slice(11,16),x.administration.amounts?.[0]?.quantity.value])).toEqual([["12:00",2],["12:00",2]]);
}
it.each([["Do not give 3 tablets IV.","47625008",3],["Do not inject 1 mL intramuscularly.","78421000",1],["Do not give 3 tablets PO at 08:00.","26643006",3],["Do not give 3 tablets.",undefined,3],["Do not take 1 tablet.",undefined,1]]as const)("only the original prohibition owns its explicitly selected Route: %s",(s,code,n)=>{
 for(const left of [true,false]){const independent="Take 2 tablets at noon.";for(const w of wires(left?s+" "+independent:independent+" "+s)){check(w,code,n);
  for(const locale of ["en","th"])for(const read of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(read,code,n);}}
});
it("respects the current Route in an independently edited detached warning, not the old lexical label",()=>{
 const s="Do not inject 1 mL IV. Take 2 tablets at noon.";
 function change(v:any){if(!v||typeof v!=="object")return;if(v.system==="http://snomed.info/sct"&&v.code==="47625008"){v.code="78421000";v.display="Intramuscular route";}for(const attr of Object.values(v))change(attr);}
 for(const w of wires(s).slice(1,3)){change(w);for(const locale of ["en","th"])for(const read of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(read,"78421000",1);}
});
