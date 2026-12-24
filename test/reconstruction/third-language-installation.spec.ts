import {it,expect} from "vitest";
import {parseSig,formatSig,nextDueDoses,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,registerMedicationLanguagePack,registerMedicationLexerLocalePack,RouteCode} from "../../src";
import {spanish} from "../../examples/language-packs/spanish";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {medicationGrammarFamilies} from "../../src/composition/language-families";
import {checkLexicalWork} from "../../src/composition/lexical-equations";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const es={locale:"es"},detach=<T>(s:T):T=>JSON.parse(JSON.stringify(s));
const opts={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:9};
const wires=(q:ReturnType<typeof parseSig>)=>[q.meta.canonical.course!,q.fhir,q.fhirNext,toFhirR5Dosages(q.fhirNext)].map(detach);
const sums=(s:string,locale:string)=>wires(parseSig(s,{locale})).map(w=>[nextDueDoses(w,opts),calculateTotalUnits({...opts,dosage:w}).totalUnits]);
it("uses new declarations after public registration without changing previous EN or TH results",()=>{
 const en="Take 2 tablets orally at 08:00.",th="กิน 2 เม็ด ตอนเที่ยง",before=[sums(en,"en"),sums(th,"th")];
 const locale="qax",s="Tome dos comprimidos por vía oral a las ocho.";
 expect(importCanonicalCourse(parseSig(s,{locale}).fhirNext).stages.flatMap(t=>t.administrations).flatMap(a=>a.amounts??[])).toHaveLength(0);
 registerMedicationLanguagePack({...spanish,locale});
 expect(sums(s,locale)[0][1]).toBe(14);expect([sums(en,"en"),sums(th,"th")]).toEqual(before);
 const words=spanish.lexicon.words!.map(w=>w.form==="dos"?{form:"dos",number:3}:w);
 registerMedicationLanguagePack({...spanish,locale,lexicon:{...spanish.lexicon,words}});
 expect(sums(s,locale)[0][1]).toBe(21);expect([sums(en,"en"),sums(th,"th")]).toEqual(before);
 expect(()=>registerMedicationLexerLocalePack({locale,apply:()=>[]})).toThrow(/declared/);
});
it.each([
 ["Tome dos comprimidos por vía oral a las ocho.",2,8,14,undefined],
 ["Tome un comprimido por vía oral a la una.",1,1,7,undefined],
 ["Tómese dos comprimidos por vía oral a las ocho.",2,8,14,undefined],
 ["Tome dos comprimidos por vía oral a las ocho el 06/01/2027.",2,8,2,"2027-01-06"],
 ["Tome dos comprimidos por vía oral a las ocho el 6 de enero de 2027.",2,8,2,"2027-01-06"]
] as const)("reuses the one clinical grammar through four independent publications and its own localized text: %s",(raw,dose,hour,total,ymd)=>{
 registerMedicationLanguagePack(spanish);const p=parseSig(raw,es);expect(p.meta.leftoverText).toBeUndefined();
 function check(w:ReturnType<typeof wires>[number]){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(a.flatMap(a=>a.amounts??[]).map(a=>[a.quantity.value,a.quantity.unit])).toEqual([[dose,"tab"]]);expect(a.find(a=>a.amounts?.length)?.route?.coding?.[0]?.code).toBe(RouteCode["Oral route"]);
  expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(total);const due=nextDueDoses(w,opts);expect(new Date(due[0]).getUTCHours()).toBe(hour);
  if(ymd)expect(due).toHaveLength(1),expect(due[0].slice(0,10)).toBe(ymd);}
 for(const w of wires(p)){check(w);const l=formatSig(w,"long",{locale:"es",realizationMode:"normalized"});
  expect(l).toMatch(/^Tome (dos comprimidos|un comprimido) por vía oral a (las ocho|la una)/);
  const q=parseSig(l,es);expect(q.meta.leftoverText).toBeUndefined();for(const v of wires(q))check(v);}
});
it.each(["Tome dos comprimidos por vía oral a la ocho.","Tome un comprimido por vía oral a las una.","Tome dos incógnitas por vía oral a las ocho.","Tome dos comprimidos por vía oral a las ocho el 31 de junio de 2027."])("does not publish unattested administrations or repair wrong local syntax: %s",raw=>{
 registerMedicationLanguagePack(spanish);for(const d of wires(parseSig(raw,es)))expect(nextDueDoses(d,opts)).toEqual([]);
});
it("retains an explicitly scheduled imperative and its original uncounted form without inventing a supply",()=>{
 const locale="qax-form";registerMedicationLanguagePack({...spanish,locale});
 const raw="Tome comprimidos por vía oral a las ocho.";
 const check=(w:ReturnType<typeof wires>[number])=>{
  const [a]=importCanonicalCourse(w).stages.flatMap(p=>p.administrations);expect(a.amounts??[]).toEqual([]);
  expect(a.method?.coding?.[0]?.code).toBe("738990001");expect(a.route?.coding?.[0]?.code).toBe(RouteCode["Oral route"]);
  expect(a.syntax?.instructionGraph?.actions.flatMap(f=>f.args).some(o=>o.role==="object"&&(o.conceptId==="medication-tablet"||o.normalized==="tab"&&o.components?.some(c=>c.role==="head")))).toBe(true);
  expect(nextDueDoses(w,{...opts,limit:2}).map(t=>t.slice(0,16))).toEqual(["2027-01-04T08:00","2027-01-05T08:00"]);
  expect(()=>calculateTotalUnits({...opts,dosage:w})).toThrow(expect.objectContaining({code:"missing-dose"}));
 };
 for(const w of wires(parseSig(raw,{locale}))){
  check(w);for(const l of [locale,"en","th"])for(const q of wires(parseSig(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),{locale:l})))check(q);
 }
 // The form and clock alone never supply a missing prescriptive head.
 for(const w of wires(parseSig("Comprimidos por vía oral a las ocho.",{locale})))expect(nextDueDoses(w,opts)).toEqual([]);
});
it("proves admission of the real article-hour relation from native vocabulary rows, including repeated inputs",()=>{
 registerMedicationLanguagePack(spanish);const fs=medicationGrammarFamilies("es");const report=checkLexicalWork({lexicalPorts:fs.flatMap(f=>f.lexicalPorts),phraseRules:fs.flatMap(f=>f.phraseRules)});
 expect(report.ports).toHaveLength(3);for(const p of report.ports){expect(p.issues).toEqual([]);expect(p.activeProjectionSteps).toBeGreaterThan(0);}
 for(const n of [1,2,4,8]){const raw=Array.from({length:n},()=>"Tome dos comprimidos por vía oral a las ocho.").join(" "),tokens=tokenize(raw,es);
  const r=recognize.withSourceCertificate({state:new ParserState(raw,tokens),tokens,limit:tokens.length,dateSpans:[],options:es}),row=r.sourceCertificate?.rows.find(x=>x.id==="es.clock.article-agreement");
  expect(r.best(completedUtterance)).toBeDefined();expect(r.sourceCertificate?.supported).toBe(true);expect(Number(row?.pairFactor)).toBeGreaterThan(0);}
});
