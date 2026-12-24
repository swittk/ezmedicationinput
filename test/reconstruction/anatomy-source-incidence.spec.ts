import {expect,it} from "vitest";
import {chartFor} from "./original-runtime-chart";
import {anatomicalLengths,anatomicalSource} from "./geometry-cohort-sources";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";import {parseSig,importCanonicalCourse} from "../../src/index";
const entries=chartFor([completedUtterance]);
it("does not multiply local geometry across remote independent recipients",()=>{
 let previous:number|undefined;
 for(const n of anatomicalLengths){
 const raw=anatomicalSource(n),tokens=tokenize(raw,{}),ctx={state:new ParserState(raw,tokens),tokens,limit:tokens.length,dateSpans:[]};
 const r=entries(ctx),steps=r.metrics.binaryAttempts;expect(r.best(completedUtterance)).toBeDefined();
 if(previous!==undefined&&n>=4)expect(steps).toBeLessThanOrEqual(previous*2+8);
 previous=steps;
 const ms=importCanonicalCourse(parseSig(raw).fhirNext).stages.flatMap(s=>s.administrations);expect(ms.filter(m=>m.siteSpatialRelation?.targetCoding?.code==="82169009"&&m.syntax?.site?.restrictions?.length===1&&m.amounts?.[0].quantity?.value===1)).toHaveLength(n);
 }
});