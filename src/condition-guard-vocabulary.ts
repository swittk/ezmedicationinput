import {relationHasGrammarFeature,resolveActionRelationSurface} from "./relation-terminology";
import {medicationConditionLexicon as source,circumstantialConditionLeads as circumstances,prnStandaloneReasonLeads as standaloneReasons} from "./hpsg/lexical-classes.json";
export interface ConditionMarkerSurface {
 readonly text:string;readonly marker:"if"|"only-if"|"unless";readonly english?:boolean;
 readonly optionalSpaces?:boolean;readonly following?:string;readonly circumstance?:true;
}
/** A temporal conjunction is a guard only before an actual selected
 * clinical proposition. Declare its stock spellings once for both reading
 * and rendering (which must not mistake the original marker for an
 * untranslated qualification on the patient finding). */
export const temporalConditionMarkers=standaloneReasons.filter(text=>{
 const relation=resolveActionRelationSurface(text);
 return relationHasGrammarFeature(relation,"conditionScope")&&relationHasGrammarFeature(relation,"symptomOnsetPrnLead");
});
/** The terminology table is the original source for both accepted token
 * sequences and the existing locale provider's matching expressions. */
export const registeredGuardSurfaces:readonly ConditionMarkerSurface[]=(()=>{
 const rows:ConditionMarkerSurface[]=[];
 for(const {marker,surfaces,english,optionalSpaces,following} of source.guardHeads)
   for(const text of surfaces)rows.push({text,marker:marker as ConditionMarkerSurface["marker"],english,optionalSpaces,following});
 for(const {surfaces,english} of source.bareGuardHeads)
   for(const text of surfaces)rows.push({text,marker:"if",english});
 for(const text of temporalConditionMarkers)if(!rows.some(v=>v.text===text))rows.push({text,marker:"if",english:true});
 for(const parts of circumstances)rows.push({text:parts.join(" "),marker:"if",english:true,circumstance:true});
 return rows;
})();
const literal=(s:string)=>s.replace(/[.*+?${}()|[\]\\]/g,"\\$&");
export function guardExpression(row:ConditionMarkerSurface):string{
 const parts=row.text.split(" ").map(literal);
 const boundary=row.english?"\\b":"",lead=boundary+parts.join(row.optionalSpaces?"\\s*":"\\s+");
 return lead+(row.marker==="if"?row.english?"\\s+":"\\s*":boundary)+(row.following?"(?=\\s*"+literal(row.following)+")":"");
}
export const explicitGuardExpression=registeredGuardSurfaces.filter(r=>r.marker!=="if").map(guardExpression).join("|");
export const unlessExpression="^(?:"+registeredGuardSurfaces.filter(r=>r.marker==="unless").map(guardExpression).join("|")+")";
export const bareGuardGroups=source.bareGuardHeads.map(group=>({
 lead:"(?:"+group.surfaces.map(text=>guardExpression({text,marker:"if",english:group.english})).join("|")+")",
 contextDayAhead:group.contextDayAhead
}));


/** Existing position-based compatibility API returns one match; the original
 * finite source itself keeps all candidates. A configured vocabulary is
 * authoritative, never paired with an unrelated inherited stock regex. */
export function finiteGuardCompatibility(rows:readonly ConditionMarkerSurface[]){
 const expressions=(accept:(r:ConditionMarkerSurface)=>boolean)=>{
   const selected=rows.filter(accept).slice().sort((a,b)=>b.text.length-a.text.length);
   return selected.length?"(?:"+selected.map(guardExpression).join("|")+")":"(?!)";
 };
 return {guardLead:new RegExp(expressions(r=>r.marker!=="if"),"iu"),
    unlessLead:new RegExp("^"+expressions(r=>r.marker==="unless"),"iu"),
    bareLead:new RegExp(expressions(r=>r.marker==="if"&&!r.circumstance),"iu"),
    circumstantialGuard:new RegExp(expressions(r=>!!r.circumstance),"iu")};
}
