import {expect,it} from "vitest";
import {chartFor} from "./original-runtime-chart";
import {intervalLengths,intervalSource,partitiveLengths,partitiveSource} from "./geometry-cohort-sources";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
import {parseSig,importCanonicalCourse} from "../../src/index";
const recognize=chartFor([completedUtterance]);
function check(s:string){const tokens=tokenize(s,{}),ctx={state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};
 const run=recognize(ctx);expect(run.best(completedUtterance)).toBeDefined();return run.metrics.binaryAttempts;}
it("retains every independent measured interval and its actual source-incidence under repeated adjacent clauses",()=>{
 let previous:number|undefined;
 for(const n of intervalLengths){
  const s=intervalSource(n);
  const p=parseSig(s),a=importCanonicalCourse(p.fhirNext).stages.flatMap(s=>s.administrations).flatMap(m=>m.amounts??[]);expect(a.map(x=>x.range?.low?.value)).toEqual(Array.from({length:n},(_,i)=>i+1));
  const g=check(s);
  // A second independent phrase installs the exterior boundary. Doubling
  // an established repeated tape must not multiply its per-owner fanout.
  if(previous!==undefined&&n>=4)expect(g).toBeLessThanOrEqual(previous*2+8);
  previous=g;
 }
});
it("does not clip an arbitrarily long partitive or turn it into independent additional quantities",()=>{
 let before:number|undefined;
 for(const n of partitiveLengths){const s=partitiveSource(n);const g=check(s);
 const a=importCanonicalCourse(parseSig(s).fhirNext).stages.flatMap(s=>s.administrations).flatMap(m=>m.amounts??[]);
 expect(a).toHaveLength(1);expect(a[0].range).toMatchObject({low:{value:1,unit:"mg"},high:{value:2,unit:"mg"}});
 expect(a[0].rateRatio).toMatchObject({numerator:{value:500,unit:"mL"},denominator:{value:4,unit:"h"}});
 if(before!==undefined)expect(g).toBe(before);before=g;
 }
});