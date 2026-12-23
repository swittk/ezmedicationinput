import {describe,it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,toFhirR5Dosages} from "../../src";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
import {recognize,families} from "../../src/composition/registry";
import {checkBoundedGrammar} from "../../src/composition/bounded";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
const settings={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function chart(text:string,alter?:(xs:ReturnType<typeof tokenize>)=>void){
 const tokens=tokenize(text,{});if(alter)alter(tokens);return recognize({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]});
}
function inspect(w:any,independent:boolean){
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(a[0].amounts?.[0].quantity?.value).toBe(1);expect(a[0].schedule?.recurrence?.clocks).toEqual(["08:00:00","20:00:00"]);
 if(independent){expect(a).toHaveLength(2);expect(a[0].schedule?.recurrence?.dayOfWeek||[]).toEqual([]);
  expect(a[1].amounts?.[0].quantity?.value).toBe(2);expect(a[1].schedule?.recurrence?.dayOfWeek).toEqual(["tue"]);expect(a[1].schedule?.recurrence?.anchors).toEqual(["NOON"]);}
 else{expect(a).toHaveLength(1);expect(a[0].schedule?.recurrence?.dayOfWeek).toEqual(["mon"]);expect(calculateTotalUnits({...settings,dosage:w}).totalUnits).toBe(2);}
}
describe("registered exact physical series demand",()=>{
 it.each(["Take 1 tablet (at 08:00 and at 20:00) on Monday.","รับประทานครั้งละ 1 เม็ด (เวลา 08:00 และ เวลา 20:00) ในวันจันทร์","Take 1 tablet (at 08:00 and at 20:00) and take 2 tablets at noon on Tuesday."])("keeps actual local and independent owners through both generated languages: %s",t=>{
  const source=parseSig(t),independent=t.endsWith("Tuesday."); expect(source.meta.leftoverText).toBeFalsy();
  for(const w of [source.meta.canonical.course!,source.fhir,source.fhirNext,toFhirR5Dosages(source.fhirNext)]){
    inspect(w,independent);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(label,{locale});expect(q.meta.leftoverText,label).toBeFalsy();inspect(q.fhirNext,independent);}}
 });
 it("does not confuse a coextensive but different original closure with the actual paired occurrence",()=>{
  const t="Take 1 tablet (at 08:00 and at 20:00) on Monday.";
  expect(chart(t).metrics.seriesQueries).toBeGreaterThan(0);
  const foreign=chart(t,xs=>{const end=xs.find(x=>x.closingParenthesis)!;end.closingParenthesis={...end.closingParenthesis!};});
  expect(foreign.metrics.seriesQueries).toBe(0);
  const none=chart(t,xs=>{const end=xs.find(x=>x.closingParenthesis)!;delete end.closingParenthesis;});expect(none.metrics.seriesQueries).toBe(0);
  const ordinary=chart("Take 1 tablet at 08:00 and at 20:00 on Monday.");
  expect([ordinary.metrics.seriesQueries,ordinary.metrics.seriesArcs,ordinary.metrics.seriesVisited]).toEqual([0,0,0]);expect(ordinary.best(completedUtterance)?.value.members.length).toBe(1);
 });
 it("derives its seam width, original demand and per-start posting bounds from each actual installed input",()=>{
  const report=checkBoundedGrammar({lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)}),ss=report.rows.filter(x=>x.id.startsWith("time.paired-series/"));expect(report.supported).toBe(true);expect(ss).toHaveLength(4);
  for(const r of ss){expect(r.series?.demandsPerStart).toBe(1);expect(r.series?.demandsPerEnd).toBe(1);expect(Number(r.series?.stemWidth)).toBeGreaterThan(0);expect(Number(r.series?.stemPerStart)).toBeGreaterThan(0);expect(Number(r.series?.linkPerStart)).toBeGreaterThan(0);}
 });
});