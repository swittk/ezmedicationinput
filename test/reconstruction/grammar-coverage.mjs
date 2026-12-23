// Read actual installed declarations, lexical receipts and completed public proofs.
// node test/reconstruction/grammar-coverage.mjs <checkout> <clinical-evidence.json> <operation-matrix.json>
// A lexical match is coverage of a spelling, NOT proof that all programs of its family parse.
import { readFile } from 'node:fs/promises';
import { withObservedPublicKernel } from './kernel-observer.mjs';
const [checkout,clinicalFile,matrixFile]=process.argv.slice(2);if(!matrixFile)throw Error('checkout, clinical-evidence JSON, operation-matrix JSON required');
const clinical=JSON.parse(await readFile(clinicalFile)), matrix=JSON.parse(await readFile(matrixFile));
const dictionary={},relations={},sourceViolations=[];let observing;
function decorate(compile,g){
  const compiled=compile(g);
  return {...compiled,parse(n,seeds,...sourceArguments){
    if(observing)for(const e of seeds){
      const s=e.source;
      if(e.start!==0||e.end!==n||s?.input!==observing.text||s.text!==observing.text)continue;
      if(observing.kind==='action' && (e.port.id==='action.vocabulary.authored'||e.port.id==='action.vocabulary.normalized') &&
          e.vocabularyMatch?.row?.definition?.code===observing.id){
        const v=e.selectedResult.value,tokens=sourceArguments[1];
        observing.seen=true;
        if(e.producer!==e.port||v.source!==s||s.first!==tokens[e.start]||s.last!==tokens[e.end-1]||v.frame.span.start!==s.first.sourceStart||v.frame.span.end!==s.last.sourceEnd||
          v.frame.args.length||s.range.start!==0||s.range.end!==observing.text.length)
          sourceViolations.push([observing.id,observing.text,'not an original unsaturated source head']);
      }
      if(observing.kind==='relation'&&e.producer===e.port&&e.value?.relation===observing.id)observing.seen=true;
    }
    return compiled.parse(n,seeds,...sourceArguments);
  }};
}
function probe(api,kind,id,spellings){
  const chosen=new Map();for(const phrase of spellings){if(typeof phrase!=='string'||!phrase.trim())continue;
    const locale=/[ก-๛]/.test(phrase)?'th':'en';if(!chosen.has(locale))chosen.set(locale,phrase);}
  const results={};
  for(const [locale,text] of chosen){observing={text,id,kind,seen:false};
    try{api.parseSig(text,{locale});}catch(e){throw Error("Coverage probe failed: "+JSON.stringify([kind,id,locale,text]),{cause:e});}
    results[locale]=observing.seen?'original-lexical-witness':'unwitnessed';}
  observing=undefined;return results;
}
await withObservedPublicKernel(checkout,decorate,api=>{
  for(const action of api.listMedicationInstructionActions()){
    const profile=action.argumentParser??'(intrinsic/default)';
    (dictionary[profile]??={})[action.code]=probe(api,"action",action.code,[...action.aliases??[],action.display,action.i18n?.th]);
  }
  for(const r of api.listAdviceRelationDefinitions()){
    const th=(r.localeLexemes?.th??[]).map(x=>x.surface);
    relations[r.relation]={semanticClass:r.semanticClass,surface:probe(api,"relation",r.relation,[...r.actionSurfaces??[],...r.adviceSurfaces??[],...th])};
  }
});
const take=Object.values(dictionary).find(profile=>profile.take)?.take;
if(take?.en!=='original-lexical-witness'||take?.th!=='original-lexical-witness')
  throw Error('No verified original EN/TH Take source: '+JSON.stringify(take));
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
  invalidLegacyContracts,sourceViolations,unparsableProbes:[]},null,2));
if(sourceViolations.length)process.exitCode=1;
