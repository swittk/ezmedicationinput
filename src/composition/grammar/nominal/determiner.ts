import {boundedPort,declaredLexical,lexRead,lexicalVocabulary,oneOf,tokenText} from "../../bounded";
import {INSTRUCTION_NOMINAL_ARTICLES} from "../../../hpsg/lexical-classes";
import {BODY_SITE_SOURCE_LEAD_PREFIXES} from "../../../body-site-context-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {LocalNominal,Source} from "../action/terms";
// Both are legit on a Site noun. An anatomy-specific prefix is not a
// determiner on a Substance, equipment, drug, or unknown noun phrase.
const words=new Set([...INSTRUCTION_NOMINAL_ARTICLES,...BODY_SITE_SOURCE_LEAD_PREFIXES]);
const rows=[...words].map(surface=>({words:lexVocabulary(surface).map(t=>t.lower),general:INSTRUCTION_NOMINAL_ARTICLES.has(surface)})).filter(r=>r.words.length);
const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
export const nominalDeterminer=boundedPort<{general:boolean},Source>("nominal.determiner",{general:oneOf(true,false)},
 declaredLexical(table,{general:lexRead("row","general")},lexRead("source"),{source:"occurrence"}));
export function determined<T extends LocalNominal>(s:Source,n:T):T{
 const tail=n.source,range={start:s.range.start,end:tail.range.end};
 return {...n,source:{...tail,first:s.first,range,text:s.input.slice(range.start,range.end)}};
}

/** A determined phrase selected as a direct Object carries the full
 * original argument interval. Its coding stays on the selected head noun;
 * the source locale keeps its own article, other locales their noun wording. */
export function determinedObject<T extends LocalNominal>(d:Source,n:T):T{
 const full=determined(d,n),s=full.source,a=full.argument;
 return {...full,argument:{...a,text:s.text,span:s.range,...(s.sourceLocale?{i18n:{...a.i18n,[s.sourceLocale]:s.text}}:{})}};
}

/** A descriptive modifier on a genuinely selected concrete head is not a
 * newly coded material or piece of equipment. The full literal phrase
 * stays editable; only the original head component owns its coding. */
export function describedNominal<T extends LocalNominal>(m:Source,n:T):T{
 const full=determined(m,n),source=full.source;
 return {...full,argument:{...n.argument,text:source.text,span:source.range,i18n:undefined,
   normalized:source.text,components:[{role:"qualifier",text:m.text},{role:"head",text:n.argument.text,coding:n.argument.coding}]}};
}
