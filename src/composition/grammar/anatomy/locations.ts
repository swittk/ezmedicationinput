import {boundedPort,declaredLexical,lexRead,lexicalVocabulary,oneOf,tokenText} from "../../bounded";
import {requiresComplement} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {listBodySiteRelationDefinitions,listAdviceRelationDefinitions,resolveActionRelationSurfaceCandidates,type BodySiteRelationDefinition} from "../../../relation-terminology";
import type {Token} from "../../../parser-state";
import {AdviceRelation} from "../../../types";
import type {Source} from "../action/terms";

/** The same original preposition can govern a clinical destination or locate
 * one named Site on another. Register the lexical alternatives once; neither
 * the head noun nor the receiving medication selects a meaning in this layer. */
export type LocationUse="spatial"|"exterior"|"interior";
export interface Operator {readonly source:Source;readonly spatial?:BodySiteRelationDefinition;readonly governor?:AdviceRelation;}
interface Row {readonly surface:string;readonly words:string[];readonly use:LocationUse;readonly spatial?:BodySiteRelationDefinition;readonly governor?:AdviceRelation;readonly preference:string;}
const spatial=new Map<string,BodySiteRelationDefinition[]>(),governors=new Map<string,Set<AdviceRelation>>();
for(const d of listBodySiteRelationDefinitions())if(d.locative){
 const spellings=new Set(d.aliases);
 for(const lang of Object.keys(d.realization)){const form=d.realization[lang];if(form?.strategy==="prefix")spellings.add(form.surface);}
 for(const surface of spellings){let entries=spatial.get(surface);if(!entries)spatial.set(surface,entries=[]);entries.push(d);}
}
function add(surface:string,g:AdviceRelation){let set=governors.get(surface);if(!set)governors.set(surface,set=new Set());set.add(g);}
for(const d of listAdviceRelationDefinitions())if(d.semanticClass==="locative"){
 const spelling=(s:string)=>{const tokens=lexVocabulary(s);if(resolveActionRelationSurfaceCandidates(s).indexOf(d.relation)>=0||(tokens.length===1&&tokens[0].canonical===d.relation))add(s,d.relation);};
 for(const s of d.actionSurfaces)spelling(s);
 for(const lang of Object.keys(d.realization)){const s=d.realization[lang];if(s)spelling(s);}
 for(const lang in d.localeLexemes)for(const x of d.localeLexemes[lang]??[])if(!x.onlyBefore?.length)spelling(x.surface);
}
for(const [s,ds] of spatial)if(ds.some(d=>d.canonical==="inside"))add(s,AdviceRelation.In);
const rows:Row[]=[];
for(const surface of new Set([...spatial.keys(),...governors.keys()])){
 const words=lexVocabulary(surface).map(t=>t.lower);if(!words.length)continue;
 const gs=governors.get(surface),ds=spatial.get(surface);
 if(gs)for(const governor of gs){
  const use=governor===AdviceRelation.In||governor===AdviceRelation.Into?"interior":"exterior";
  if(ds)for(const d of ds)rows.push({surface,words,governor,use,spatial:d,preference:governor+"/"+d.canonical});
  else rows.push({surface,words,governor,use,preference:governor});
 }else if(ds)for(const d of ds)rows.push({surface,words,spatial:d,use:"spatial",preference:d.canonical});
}
const table=lexicalVocabulary<Row,Token>(rows,r=>r.words,tokenText<Token>("lower"));
export const usage=oneOf("spatial","exterior","interior");
export const op=boundedPort<{use:LocationUse},Operator>("anatomy.original-location-operator",{use:usage},declaredLexical<typeof table,{use:LocationUse},Source,Operator>(table,
 {use:lexRead("row","use")},{realize:({match,source})=>({source,governor:match.row.governor,spatial:match.row.spatial})},
 {source:"occurrence",preference:lexRead("row","preference"),spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
requiresComplement(op);
