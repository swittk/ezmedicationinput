import type {CanonicalSigClause,RouteCode} from "../types";
import type {SigFormatContext} from "../i18n";

/** A finite production over an already selected single clinical clause. It
 * cannot inspect input text, visit other members, invoke a parser, or create
 * an administration. An unsupported field leaves the existing complete
 * default rendition intact rather than printing a deceptively simpler dose. */
export type ClauseWord =
 | {readonly field:"method";readonly forms:readonly {system:string;code:string;text:string}[]}
 | {readonly field:"quantity";readonly forms?:Readonly<Record<string,string>>;readonly digits?:true}
 | {readonly field:"unit";readonly forms:Readonly<Record<string,{one:string;other:string}>>}
 | {readonly field:"route";readonly optional?:true;readonly forms:Readonly<Partial<Record<RouteCode,string>>>}
 | {readonly field:"clock";readonly forms:Readonly<Record<string,string>>}
 | {readonly field:"civil-date";readonly prefix?:string;readonly format:"iso"|"dmy"|"mdy"};
export interface MedicationClauseTemplate {
 readonly words:readonly ClauseWord[];readonly join?:string;readonly end?:string;
}
const has=(x:unknown)=>x!==undefined&&x!==null&&x!==false&&(!Array.isArray(x)||x.length>0);
function otherFields(v:object|undefined,allowed:ReadonlySet<string>):boolean{
 if(v)for(const key of Object.keys(v))if(!allowed.has(key)&&has((v as Record<string,unknown>)[key]))return true;
 return false;
}
const scheduleFields=new Set(["calendarEvents","timeOfDay"]),plainAmount=new Set(["value","unit"]),none=new Set<string>();
type Reader=(c:CanonicalSigClause)=>string|undefined;
function word(w:ClauseWord):Reader{
 switch(w.field){
  case "method":{const labels=new Map(w.forms.map(c=>[c.system+"|"+c.code,c.text] as const));
   return c=>{const m=c.method?.coding;return m?.code?labels.get(m.system+"|"+m.code):undefined;};}
  case "quantity":return c=>{const v=c.dose?.value;return v===undefined?undefined:w.forms?.[String(v)]??(w.digits?String(v):undefined);};
  case "unit":return c=>{const u=c.dose?.unit&&w.forms[c.dose.unit];return u?c.dose?.value===1?u.one:u.other:undefined;};
  case "route":return c=>c.route?.code===undefined?(w.optional?"":undefined):w.forms[c.route.code];
  case "clock":return c=>{const t=c.schedule?.timeOfDay?.[0];return !t?"":w.forms[t]??(t.length===8&&t.slice(5)===":00"?w.forms[t.slice(0,5)]:undefined);};
  case "civil-date":return c=>{const d=c.schedule?.calendarEvents?.[0];if(!d)return "";if(d.fhirDateTime!==undefined||!d.isoDate||d.calendar&&d.calendar!=="gregory")return;
   const iso=d.isoDate,value=w.format==="iso"?iso:w.format==="dmy"?iso.slice(8)+"/"+iso.slice(5,7)+"/"+iso.slice(0,4):iso.slice(5,7)+"/"+iso.slice(8)+"/"+iso.slice(0,4);
   return (w.prefix??"")+value;};
 }
}
export function compileMedicationClauseTemplate(template:MedicationClauseTemplate){
 const readers=template.words.map(word),fields=new Set(template.words.map(w=>w.field));
 if(!fields.has("quantity")||!fields.has("method")||!fields.has("unit"))throw TypeError("A scalar medication template must render its method, quantity and unit");
 return (ctx:SigFormatContext):string=>{
  const c=ctx.clause,s=c.schedule;
  if(c.dose?.value===undefined||!c.dose.unit||otherFields(c.dose,plainAmount)||!c.method?.coding?.code||
   c.instructionGraph?.actions.length||c.instructionScopes?.length||c.additionalInstructions?.length||c.leftovers.length||
   c.site||c.prn||c.provisionalSchedule||c.regimenAdjustment||c.administrationTargetGroup||c.administrationTechnique||
   c.patientInstruction||otherFields(c.clinicalAdjuncts,none)||otherFields(s,scheduleFields)||
   c.route&&!fields.has("route")||s?.timeOfDay?.length&&(!fields.has("clock")||s.timeOfDay.length!==1)||
   s?.calendarEvents?.length&&(!fields.has("civil-date")||s.calendarEvents.length!==1))return ctx.defaultText;
  const parts:string[]=[];for(const read of readers){const term=read(c);if(term===undefined)return ctx.defaultText;if(term)parts.push(term);}
  return parts.join(template.join??" ")+(template.end??".");
 };
}
