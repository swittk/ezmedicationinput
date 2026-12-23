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
export const spanish:MedicationLanguagePack={
 locale:"es",lexicon:{dateOrder:"DMY",tokenization:"surface-words",
  words:[{form:"tome",lexeme:"take"},{form:"tómese",lexeme:"take"},{form:"dos",number:2},{form:"un",number:1},{form:"una",number:1},
   {form:"comprimido",unit:"tab"},{form:"comprimidos",unit:"tab"}],
  months:[{month:1,forms:["enero"]},{month:6,forms:["junio"]}],dateGovernors:[{relation:"event",surface:"el"}],
  namedDateLayouts:[["day",{literal:"de"},"month",{literal:"de"},"year"]],calendars:["gregory"]
 },routes:[{surface:"por vía oral",route:oral}],grammar:()=>[spanishClock()],
 rendering:{words:[
  {field:"method",forms:[{system:"http://snomed.info/sct",code:"738990001",text:"Tome"}]},
  {field:"quantity",forms:{"1":"un","2":"dos"}},
  {field:"unit",forms:{tab:{one:"comprimido",other:"comprimidos"}}},
  {field:"route",forms:{[oral]:"por vía oral"}},
  {field:"clock",forms:{"01:00":"a la una","08:00":"a las ocho"}},
  {field:"civil-date",format:"dmy",prefix:"el "}
 ]}
};
