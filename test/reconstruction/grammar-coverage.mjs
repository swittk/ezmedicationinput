// Read actual installed declarations, lexical receipts and completed public proofs.
// node test/reconstruction/grammar-coverage.mjs <checkout> <clinical-evidence.json> <operation-matrix.json>
// A lexical match is coverage of a spelling, NOT proof that all programs of its family parse.
import { readFile } from 'node:fs/promises';
import { withObservedPublicKernel } from './kernel-observer.mjs';
const [checkout,clinicalFile,matrixFile]=process.argv.slice(2);if(!matrixFile)throw Error('checkout, clinical-evidence JSON, operation-matrix JSON required');
const clinical=JSON.parse(await readFile(clinicalFile)), matrix=JSON.parse(await readFile(matrixFile));
const dictionary={},relations={},failures=[],sourceViolations=[];let observing;
function decorate(compile,g){
  const compiled=compile(g);
  return {...compiled,parse(n,seeds){
    if(observing)for(const e of seeds){
      const v=e.value,s=e.source;
      if(e.start!==0||e.end!==n||s?.input!==observing.text||s.text!==observing.text)continue;
      if(e.port.id==='action.head'&&v.definition?.code===observing.id){
        observing.seen=true;
        if(v.source!==s||v.frame.span.start!==s.first.sourceStart||v.frame.span.end!==s.last.sourceEnd||
          v.frame.args.length||s.range.start!==0||s.range.end!==observing.text.length)
          sourceViolations.push([observing.id,observing.text,'not an original unsaturated source head']);
      }
      if(e.port.id==='action.argument-governor'&&v.relation===observing.id)observing.seen=true;
    }
    return compiled.parse(n,seeds);
  }};
}
function probe(api,id,spellings){
  const chosen=new Map();for(const phrase of spellings){if(typeof phrase!=='string'||!phrase.trim())continue;
    const locale=/[ก-๛]/.test(phrase)?'th':'en';if(!chosen.has(locale))chosen.set(locale,phrase);}
  const results={};
  for(const [locale,text] of chosen){observing={text,id,seen:false};
    try{api.parseSig(text,{locale});}catch(e){failures.push([id,locale,e.message]);}
    results[locale]=observing.seen?'original-lexical-witness':'unwitnessed';}
  observing=undefined;return results;
}
await withObservedPublicKernel(checkout,decorate,api=>{
  for(const action of api.listMedicationInstructionActions()){
    const profile=action.argumentParser??'(intrinsic/default)';
    (dictionary[profile]??={})[action.code]=probe(api,action.code,[...action.aliases??[],action.display,action.i18n?.th]);
  }
  for(const r of api.listAdviceRelationDefinitions()){
    const th=(r.localeLexemes?.th??[]).map(x=>x.surface);
    relations[r.relation]={semanticClass:r.semanticClass,surface:probe(api,r.relation,[...r.actionSurfaces??[],...r.adviceSurfaces??[],...th])};
  }
});
const rows=matrix.operations.map(x=>({operation:x.id,status:x.selected?'selected-proof-observed':'pending-witness',examples:x.caseIds}));
const invalidLegacyContracts={
 'procedure-as-dose':'Retain an undosed procedure and its source-local timing; it need not create an independently executable administration.',
 'row-count':'Compare clinical ownership and selected due/supply, not a prescribed number of stages or rows.',
 'ambiguous-attachment':'Accept any admissible authored reading; no forced grouping for an underspecified attachment.'
};
// Product behavior domains, not the number of distinct sentences/words or a claim of exhaustive language coverage.
const scope={
 'drug and quantity binding to a positional clock':['amount-clock','amount-clock-th'],
 'anatomical recipient/laterality and explicit route':['laterality-route'],
 'per-recipient distribution of quantity':['distributed-amount'],
 'negative amount versus independent affirmative order':['signed-distinct-amount'],
 'condition to its original procedure beside a real medication':['guard-owner'],
 'action-local elapsed duration versus temporal displacement':['local-duration','local-offset'],
 'unmeasured ordered procedures and object roles':['procedure-sequence'],
 'mutually exclusive explicit medication programs':['exclusive-alternatives'],
 'weekday conjunction versus mutually exclusive weekday':['calendar-conjunction','calendar-alternative'],
 'finite course count versus per-period quantity maximum':['course-count','per-period-limit'],
 'absolute dated course boundary':['absolute-start'],
 'sequenced phases and inheritance':['phase'],
 'dependent repeat and its triggering original occurrence':['dependent-repeat']
};
const behaviors={};for(const [name,ids] of Object.entries(scope)){
  const detail=ids.map(i=>[i,clinical.controls[i]]);
  if(detail.some(([,v])=>!v))throw Error('Missing observed clinical control: '+name);
  behaviors[name]={state:detail.every(([,v])=>v.state==='witnessed')?'witnessed-on-declared-controls':
    detail.some(([,v])=>v.verified)?'partial':'pending-migration-or-evidence',controls:ids};
}
console.log(JSON.stringify({registry:{actionCount:Object.values(dictionary).reduce((n,x)=>n+Object.keys(x).length,0),
  argumentProfileCount:Object.keys(dictionary).length,relationCount:Object.keys(relations).length,installedOperations:rows.length,
  witnessedOperations:rows.filter(x=>x.status==='selected-proof-observed').length},
  lexicalByProfile:dictionary,typedRelations:relations,operations:rows,behaviorDomains:behaviors,independentClinicalPromises:clinical.controls,
  invalidLegacyContracts,sourceViolations,unparsableProbes:failures},null,2));
if(sourceViolations.length)process.exitCode=1;
