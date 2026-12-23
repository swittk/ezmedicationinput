/** Small third-party pack example, not a clinically complete Spanish locale.
 * Only the public package entry point is used; there is no core ES import. */
import {medicationGrammar as g,RouteCode,type MedicationLanguagePack} from "../../src";
type Source=g.OriginalLanguageSource;
type Agreement={count:"singular"|"plural"};
const concord={count:g.oneOf("singular","plural")};
const hours=[{surface:"una",count:"singular",clock:"01:00"},{surface:"ocho",count:"plural",clock:"08:00"}] as const;
const article=[{surface:"a la",count:"singular"},{surface:"a las",count:"plural"}] as const;
/** Article/number agreement is syntax of the local clock phrase, not a
 * second decision about medication, Route, Amount or temporal ownership. */
export function spanishClock():g.GrammarFamily{
 const a=g.surfaceTerms(article,"es"),n=g.surfaceTerms(hours,"es");
 const articlePort=g.boundedPort<Agreement,Source>("es.clock.article",concord,g.declaredLexical<typeof a,Agreement,Source,Source>(a,{count:g.lexRead("row","count")},g.lexRead("source"),{source:"occurrence",spelling:g.literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
 const hoursPort=g.boundedPort<Agreement,{clock:string;source:Source}>("es.clock.named-hour",concord,g.declaredLexical<typeof n,Agreement,Source,{clock:string;source:Source}>(n,{count:g.lexRead("row","count")},{realize:({match,source})=>({clock:match.row.clock,source})},{source:"occurrence"}));
 return {lexicalPorts:[articlePort,hoursPort],phraseRules:[g.deriveBinary({id:"es.clock.article-agreement",left:articlePort,right:hoursPort,out:g.standingTime,
  unify:[g.agree(g.slot(articlePort,"count"),g.slot(hoursPort,"count"))],assign:{kind:g.literal("clock")},selectedInputs:"both",
  realize:(_f,a,h)=>g.originalClockValue(g.sourceThrough(a.value,h.value.source.last,"es.clock"),h.value.clock)})]};
}
const oral=RouteCode["Oral route"];
const render:NonNullable<MedicationLanguagePack["rendering"]["formatLong"]>=ctx=>{
 const c=ctx.clause,q=c.dose,s=c.schedule;
 if(c.prn||c.site||c.provisionalSchedule||c.instructionScopes?.length||c.additionalInstructions?.length||
   c.instructionGraph?.actions.some(a=>a.predicate.lemma!=="take")||
   q?.unit!=="tab"||!(q.value===1||q.value===2)||c.route?.code!==oral||
   s&&Object.keys(s).some(k=>{const v=s[k as keyof typeof s];return k!=="timeOfDay"&&k!=="calendarEvents"&&v!=null&&v!==false&&(!Array.isArray(v)||v.length>0);})||
   (s?.calendarEvents?.length??0)>1||(s?.timeOfDay?.length??0)>1)return ctx.defaultText;
 const clock=s?.timeOfDay?.[0],h=clock?hours.find(x=>clock===x.clock||clock===x.clock+":00"):undefined;
 if(clock&&!h)return ctx.defaultText;
 const d=s?.calendarEvents?.[0]?.isoDate;
 return "Tome "+(q.value===1?"un comprimido":"dos comprimidos")+" por vía oral"+
  (h?(h.count==="singular"?" a la ":" a las ")+h.surface:"")+(d?" el "+d:"")+".";
};
export const spanish:MedicationLanguagePack={
 locale:"es",lexicon:{tokenization:"surface-words",
  words:[{form:"tome",lexeme:"take"},{form:"tómese",lexeme:"take"},{form:"dos",number:2},{form:"un",number:1},{form:"una",number:1},
   {form:"comprimido",unit:"tab"},{form:"comprimidos",unit:"tab"}],
  months:[{month:1,forms:["enero"]},{month:6,forms:["junio"]}],dateGovernors:[{relation:"event",surface:"el"}],
  namedDateLayouts:[["day",{literal:"de"},"month",{literal:"de"},"year"]],calendars:["gregory"]
 },routes:[{surface:"por vía oral",route:oral}],grammar:()=>[spanishClock()],
 rendering:{formatLong:render,formatShort:ctx=>render({...ctx,style:"long"})}
};
