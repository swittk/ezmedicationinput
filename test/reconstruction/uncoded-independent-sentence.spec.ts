import {compileGrammar} from "../../src/composition/kernel";
import {compileBoundedGrammar} from "../../src/composition/bounded";
import {families} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {originalReceipts} from "../../src/composition/registered-source";
import {ParserState} from "../../src/parser-state";
import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,toFhirR5Dosages,formatSig} from "../../src";
import {parseClauseSign,parseInstructionActionProgram,tokenize} from "../../src/parser";
import {uncodedSentenceGrammar} from "../../src/composition/grammar/program/opaque";
import {sourceWork} from "../../src/composition/vocabulary";
import {lexicalDeclaration} from "../../src/composition/lexical-reading";
for(const [text,unknown,values] of [
 ["Take 1 tablet at noon. Blorz entirely.","Blorz entirely",[1]],
 ["Blorz unknown. Take 1 tablet at noon.","Blorz unknown",[1]],
 ["Take 1 tablet at noon. Unknown X. Take 2 tablets at 08:00.","Unknown X",[1,2]],
 ["Quux unparsed 5 tablets. Take 1 tablet at noon.","Quux unparsed 5 tablets",[1]],
 ["กินครั้งละ 1 เม็ด ตอนเที่ยง. ข้อมูลเพิ่มเติม ABC.","ข้อมูลเพิ่มเติม ABC",[1]]
] as const){it("keeps exactly independent source and original opaque bytes: "+text,()=>{
 const p=parseSig(text);
 expect(p.meta.leftoverText).toBeTruthy();
 const first=text.indexOf(unknown),raw=parseClauseSign(text)!;
 expect(raw.uncodedSourceRanges).toEqual([{start:first,end:first+unknown.length}]);
 expect(parseInstructionActionProgram(text,100).opaqueSpans).toEqual([{start:100+first,end:100+first+unknown.length,text:unknown}]);
 for(const t of raw.tokens)if(t.sourceStart>=first&&t.sourceEnd<=first+unknown.length)expect(raw.consumedTokenIndices).not.toContain(t.index);
 function check(w:any){const c=importCanonicalCourse(w);expect(c.stages.flatMap(s=>s.administrations).flatMap(a=>(a.amounts??[]).map(z=>z.quantity.value))).toEqual(values);}
 for(const w of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){const d=JSON.parse(JSON.stringify(w));check(d);
   for(const locale of ["en","th"] as const){const own=formatSig(d,"long",{locale,realizationMode:"normalized"});expect(own).toContain(unknown);check(parseSig(own,{locale}).fhirNext);}
 }
});}
it.each(["Take Zorbix","Take 1 tablet at noon. Otherwise blorz.","Else blorz. Take 2 tablets at noon.","กิน 1 เม็ด ตอนเที่ยง. มิฉะนั้น ABC.","Hold. Take 3 tablets at noon.","Withhold XYZ. Take 3 tablets at noon.","Repeat. Take 2 tablets at noon.","Take 2 tablets at noon. As needed unknown.","Unexplained ‘blorz. Take 5 tablets at noon.’","Either. Take 2 tablets at noon.","Take 1 tablet at noon. Or: unknown.","If blorz. Take 2 tablets at noon.","Do not. Take 2 tablets at noon.","Take 1 tablet at noon. Unless blorz.","Do not (blorz. Take 5 tablets at noon.","งด (ขนาดยาไม่ชัดเจน. กิน 5 เม็ด ตอนเที่ยง","Do not [blorz. Take 5 tablets at noon.]","Unexplained [blorz. Take 5 tablets at noon.]","Unexplained (blorz. Take 5 tablets at noon.","Do not unknown take 3 tablets. Take 1 tablet at noon.","Blorz or take 3 tablets. Take 1 tablet at noon.", "Take 3 tablets. Or Blorz.", "If unrecognized; take 3 tablets.", "Blorz or (unknown. Take 3 tablets)."])("does not salvage a fragment across unresolved scope: %s",s=>{
 expect(parseSig(s).meta.canonical.course.stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[])).toHaveLength(0);
});
it("recognizes a real correlative instead of treating Either as a forbidden word",()=>{
 const p=parseSig("Either take 1 tablet at noon or take 2 tablets at 20:00.").meta.canonical.course;
 const m=p.stages.flatMap(s=>s.administrations);expect(m.flatMap(a=>a.amounts?.map(q=>q.quantity.value)??[])).toEqual([1,2]);expect(m.every(a=>a.choice)).toBe(true);
});
it("prefers all accurate coverage; no opaque alternatives execute in winning all-known runs",()=>{
 const z="Take 1 tablet at noon. Take 2 tablets at 08:00.";
 expect(parseClauseSign(z)?.uncodedSourceRanges).toBeUndefined();expect(parseSig(z).meta.leftoverText).toBeFalsy();
 const p=uncodedSentenceGrammar.lexicalPorts[0],d=lexicalDeclaration(p)!;
 expect(d.v.perStart).toBe(1);expect(d.v.perEnd).toBe(1);expect(sourceWork(d.v)?.basis).toBe("original-partition");
});
it("partitions linear original intervals and retains only the actual winning coverage at any stated score",()=>{
 const grammar={lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)};
 const chart=compileGrammar({...grammar,phraseRules:grammar.phraseRules.map(r=>r.id==="program.complete-measured"?{...r,weight:-1e6}:r)});
 // A low-weight but actually interpreted dose must outrank treating the same entire sentence as opaque.
 for(const n of [2,4,8,16,32]){
  const text=Array.from({length:n},(_,i)=>i%2?"Blorz entirely":"Take 1 tablet at noon").join(". ")+".";
  const tokens=tokenize(text),ctx={tokens,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
  const ls=originalReceipts(grammar.lexicalPorts,ctx),source=uncodedSentenceGrammar.lexicalPorts[0];
  const rows=ls.filter(r=>r.port===source);expect(rows).toHaveLength(n);
  const starts=new Set(rows.map(r=>r.start)),ends=new Set(rows.map(r=>r.end));expect(starts.size).toBe(n);expect(ends.size).toBe(n);
  const t=lexicalDeclaration(source)!.v as any,first=t.at(tokens,0,ctx);expect(first).toBe(t.at(tokens,0,ctx));
  const run=chart.parse(tokens.length,ls,[completedUtterance],tokens,ctx),out=run.best(completedUtterance)!;
  expect(out.unanalysed).toBe(n);expect(out.value.members.filter(m=>!m.uncoded)).toHaveLength(n/2);expect(run.metrics.binaryAttempts).toBeLessThan(40*n);
 }
 const s=uncodedSentenceGrammar;expect(()=>compileBoundedGrammar({lexicalPorts:s.lexicalPorts,phraseRules:s.phraseRules},{requireLexicalWork:true})).not.toThrow();
});

it("an actual named medication with an explicit dose is not an opaque independent row",()=>{
 const text="Take Zorbix 5 tablets. Take 1 tablet at noon.";
 for(const w of [parseSig(text).fhir,parseSig(text).fhirNext]){
   const c=importCanonicalCourse(w),m=c.stages.flatMap(s=>s.administrations);
   expect(m.map(a=>a.amounts?.[0]?.quantity.value)).toEqual([5,1]);
   const theme=m[0].syntax?.instructionGraph?.actions.flatMap(f=>f.args).find(a=>a.text==="Zorbix");expect(theme?.role).toBe("theme");expect(theme?.coding).toBeUndefined();
   expect(m[0].syntax?.rawText).toContain("Zorbix");expect(m[1].syntax?.rawText).not.toContain("Zorbix");
 }
});
