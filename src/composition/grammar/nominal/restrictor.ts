/** A postpositive focus particle restricts its selected nominal, not an
 * unrelated body site or an outer IF. Its recipients declare eligibility. */
import {ACTIVITY_NOMINAL_RESTRICTORS,BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N,BODY_SITE_POSTPOSITIVE_MODIFIERS} from "../../../hpsg/lexical-classes";
import {lexInput as spell} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {boundedPort,declaredLexical,lexicalVocabulary,lexRead,lexConst,lexCase,oneOf,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {wordWindow} from "../../../utils/lexical-window";
import {lexWindow} from "../../lexical-equations";
import {frequencyAdverbs} from "../../../timing-period";
import {hardDelimiters} from "../program/terminal";
type Row={words:string[];width:number;lemma:string;surface:string;activity:boolean;site:boolean};
const rows:Row[]=[];
for(const lemma of new Set([...ACTIVITY_NOMINAL_RESTRICTORS,...BODY_SITE_POSTPOSITIVE_MODIFIERS])){
 const labels=BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N[lemma];
 for(const surface of new Set([lemma,...Object.keys(labels??{}).map(k=>labels[k])])){
  const words=spell(surface).map(t=>t.lower);if(words.length)rows.push({words,width:words.length,lemma,surface,activity:ACTIVITY_NOMINAL_RESTRICTORS.has(lemma),site:BODY_SITE_POSTPOSITIVE_MODIFIERS.has(lemma)});
 }
}
const table=lexicalVocabulary<Row,Token>(rows,r=>r.words,tokenText<Token>("lower"));
const flag=oneOf(false,true);
// Only a terminal focus belongs to a positioned event. A non-temporal
// product qualifier can also close immediately before a real frequency adverb.
// Relative offsets are the true installed phrase lengths rather than a cap.
const closed=["",...hardDelimiters,",","，",":","(",")"];
const edge=(n:number,words:readonly string[])=>lexWindow(wordWindow(["canonical","lower"],"",[[{offset:n,words}]]));
const activityEdge=lexCase(lexRead("row","activity"),[[true,lexCase(lexRead("row","width"),Array.from(new Set(rows.map(r=>r.width)),n=>
 [n,lexCase(edge(n,closed),[[true,lexConst("terminal")]],lexCase(edge(n,frequencyAdverbs()),[[true,lexConst("frequency")]],lexConst("no")))]as const),lexConst("no"))]],lexConst("no"));
type Facet={activity:"no"|"terminal"|"frequency";site:boolean};
type Focus={lemma:string;source:Source};
export const postpositiveFocus=boundedPort<Facet,Focus>("nominal.postpositive-focus",{activity:oneOf("no","terminal","frequency"),site:flag},declaredLexical<typeof table,Facet,Source,Focus>(table,
 {activity:activityEdge,site:lexRead("row","site")},{realize:({source,match})=>({source,lemma:match.row.lemma})},
 {source:"occurrence",preference:lexRead("row","lemma"),spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
