import {expect,it} from "vitest";
import {families,install} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
import {parseSig,importCanonicalCourse} from "../../src/index";
const recognize=install(families,[completedUtterance]);
function check(s:string){const tokens=tokenize(s,{}),ctx={state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};
 const now=recognize.withSourceCertificate(ctx),c=now.sourceCertificate!,a=now.metrics; expect(c.supported).toBe(true);expect(now.best(completedUtterance)).toBeDefined();
 const gross=c.rows.find(x=>x.id==="action.discharge-measured-quantity")!,cap=c.rows.find(x=>x.id==="time.independent-slot-union")!;
 return {n:tokens.length,states:a.states,steps:a.binaryAttempts,width:a.maxCellWidth,posts:a.indexedPostings,amount:gross.pairFactor,time:cap.pairFactor};}
it("retains every independent measured interval and its actual source-incidence under repeated adjacent clauses",()=>{
 let previous:{n:number;steps:number;factor:string|undefined}|undefined;
 for(const n of [1,2,4,8,16,32]){
  const s=Array.from({length:n},(_a,i)=>"Take "+(i+1)+" mg through "+(i+2)+" mg at noon.").join(" ");
  const p=parseSig(s),a=importCanonicalCourse(p.fhirNext).stages.flatMap(s=>s.administrations).flatMap(m=>m.amounts??[]);expect(a.map(x=>x.range?.low?.value)).toEqual(Array.from({length:n},(_,i)=>i+1));
  const g=check(s);
  // A second independent phrase installs the exterior boundary. Doubling
  // an established repeated tape must not multiply its per-owner fanout.
  if(previous&&previous.n>=2){expect(g.amount).toBe(previous.factor);expect(g.steps).toBeLessThanOrEqual(previous.steps*2+8);}
  previous={n,steps:g.steps,factor:g.amount};
 }
});
it("does not clip an arbitrarily long partitive or turn it into independent additional quantities",()=>{
 let before:{amount:string|undefined,steps:number}|undefined;
 for(const n of [1,4,16,64,256]){const s="Give 1 mg through 2 mg in 500 "+"of ".repeat(n)+"mL over 4 hours.";const g=check(s);
 const a=importCanonicalCourse(parseSig(s).fhirNext).stages.flatMap(s=>s.administrations).flatMap(m=>m.amounts??[]);
 expect(a).toHaveLength(1);expect(a[0].range).toMatchObject({low:{value:1,unit:"mg"},high:{value:2,unit:"mg"}});
 expect(a[0].rateRatio).toMatchObject({numerator:{value:500,unit:"mL"},denominator:{value:4,unit:"h"}});
 if(before){expect(g.amount).toBe(before.amount);expect(g.steps).toBe(before.steps);}before={amount:g.amount,steps:g.steps};
 }
});