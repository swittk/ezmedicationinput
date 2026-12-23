import {medicationConditionLexicon as source,circumstantialConditionLeads as circumstances} from "./hpsg/lexical-classes.json";
export interface ConditionMarkerSurface {
 readonly text:string;readonly marker:"if"|"only-if"|"unless";readonly english?:boolean;
 readonly optionalSpaces?:boolean;readonly following?:string;readonly circumstance?:true;
}
/** The terminology table is the original source for both accepted token
 * sequences and the existing locale provider's matching expressions. */
export const registeredGuardSurfaces:readonly ConditionMarkerSurface[]=(()=>{
 const rows:ConditionMarkerSurface[]=[];
 for(const {marker,surfaces,english,optionalSpaces,following} of source.guardHeads)
   for(const text of surfaces)rows.push({text,marker:marker as ConditionMarkerSurface["marker"],english,optionalSpaces,following});
 for(const {surfaces,english} of source.bareGuardHeads)
   for(const text of surfaces)rows.push({text,marker:"if",english});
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
