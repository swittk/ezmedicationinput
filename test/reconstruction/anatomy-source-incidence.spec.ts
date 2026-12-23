import {expect,it} from "vitest";
import {install,families} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {checkLexicalWork} from "../../src/composition/lexical-equations";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";import {parseSig,importCanonicalCourse} from "../../src/index";
const grammar={lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)};
const entries=install(families,[completedUtterance]);
it("certifies actual anatomical vocabulary and does not multiply local geometry across remote independent recipients",()=>{
 for(const p of checkLexicalWork(grammar).ports.filter(p=>p.id.startsWith("anatomy."))){expect(p.issues).toEqual([]);expect(p.activeProjectionSteps).toBeGreaterThan(0);}
 let previous:{pair:string|undefined;steps:number;states:number}|undefined;
 for(const n of [1,2,4,8,16]){
 const raw=Array.from({length:n},()=>"Apply 1 g to skin below the left knee where itchy at noon.").join(" "),tokens=tokenize(raw,{}),ctx={state:new ParserState(raw,tokens),tokens,limit:tokens.length,dateSpans:[]};
 const r=entries.withSourceCertificate(ctx),cert=r.sourceCertificate!,steps=r.metrics.binaryAttempts,states=r.metrics.states;
 expect(cert.supported).toBe(true);expect(r.best(completedUtterance)).toBeDefined();
 const pair=cert.rows.find(v=>v.id==="anatomy.locate-known-anatomy")?.pairFactor;
 expect(Number(pair)).toBeGreaterThan(0);
 if(previous&&n>=4){expect(pair).toBe(previous.pair);expect(steps).toBeLessThanOrEqual(previous.steps*2+8);}
 previous={pair,steps,states};
 const ms=importCanonicalCourse(parseSig(raw).fhirNext).stages.flatMap(s=>s.administrations);expect(ms.filter(m=>m.siteSpatialRelation?.targetCoding?.code==="82169009"&&m.syntax?.site?.restrictions?.length===1&&m.amounts?.[0].quantity?.value===1)).toHaveLength(n);
 }
});