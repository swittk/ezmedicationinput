import {medicationConditionLexicon as stock} from "./hpsg/lexical-classes.json";
import type {MedicationConditionLexicalFeatures} from "./medication-condition";
/** Morphology changes the finite finding phrase, never the identity of the
 * diagnosed finding. Lists are registered and finite, not scans of prose. */
export type FindingWording=Readonly<Record<string,readonly [prefix:string,suffix:string]>>;
export interface StateMorphology {
 readonly registered:boolean;readonly direction:"before"|"after";readonly gap:"required"|"optional";
 readonly variants:readonly {readonly parts:readonly (readonly string[])[];readonly presence?:true;readonly degree?:true;readonly wording?:FindingWording}[];
}
export interface StateSurface {readonly aspect?:import("./condition-morphology").FindingAspect;readonly surface:string;readonly direction:StateMorphology["direction"];readonly requiredGap:boolean;readonly presence?:true;readonly degree?:true;readonly wording?:FindingWording}
const literal=(s:string)=>s.replace(/[.*+?${}()|[\]\\]/g,"\\$&").replace(/ +/g,"\\s+");
function compile(groups:readonly StateMorphology[]){
 const stateLeads:RegExp[]=[],registeredStateLeads:RegExp[]=[],sources=new Map<string,readonly StateSurface[]>();
 for(const group of groups){
   const forms=new Map<string,{wording?:FindingWording;presence?:true;degree?:true}>();
   for(const {parts:template,wording,presence,degree} of group.variants){
     let phrases=[""];
     for(const words of template){const next:string[]=[];for(const p of phrases)for(const w of words)next.push(p&&w?p+" "+w:p||w);phrases=next;}
     for(const phrase of phrases)if(phrase)forms.set(phrase,{wording,presence,degree});
   }
   const surfaces=[...forms.keys()].sort((a,b)=>b.length-a.length);
   if(!surfaces.length)continue;
   const reg="(?:"+surfaces.map(literal).join("|")+")",gap=group.gap==="required"?"\\s+":"\\s*";
   const pattern=new RegExp(group.direction==="before"?"^"+reg+gap:gap+reg+"$","iu");
   (group.registered?registeredStateLeads:stateLeads).push(pattern);
   sources.set(pattern.source,surfaces.map(surface=>({surface,direction:group.direction,requiredGap:group.gap==="required",...forms.get(surface)})));
 }
 return {stateLeads,registeredStateLeads,sources};
}
export const stockStateMorphology=compile(stock.stateMorphology as unknown as StateMorphology[]);
export function registeredStateSurfaces(features:MedicationConditionLexicalFeatures){
 const seen=new Set<string>(),rows:StateSurface[]=[];
 // Replacing a provider expression cannot silently retain the old stock
 // grammar. Only the selected, identical certified expression supplies it.
 for(const r of [...features.registeredStateLeads??[],...features.stateLeads]){
   if(r.flags!=="iu")continue;
   for(const s of stockStateMorphology.sources.get(r.source)??[]){
      const key=s.direction+":"+s.requiredGap+":"+s.surface;if(!seen.has(key)){seen.add(key);rows.push(s);}
   }
 }return rows;
}
