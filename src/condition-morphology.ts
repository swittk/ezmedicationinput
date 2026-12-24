/** Lexical morphology wraps one nominal; it does not select its clinical meaning. */
export interface MedicationConditionAffix {
  prefix?: RegExp;
  suffix?: RegExp;
  nominal?: RegExp;
}
export interface MedicationConditionAspects {
  persists?: MedicationConditionAffix;
  worsens?: MedicationConditionAffix;
}

export type FindingAspect=keyof MedicationConditionAspects;
type FiniteStateWord=string|{readonly surface:string;readonly plural:true};
interface FiniteAffix {readonly surfaces:readonly FiniteStateWord[];readonly direction:"before"|"after";readonly requiredGap:boolean}
const originalForms=new WeakMap<MedicationConditionAffix,FiniteAffix>();
/** The original finite forms supply both the phrase adapter and the
 * bounded chart vocabulary. An arbitrary caller regex is not a vocabulary. */
export function finiteConditionAffix(surfaces:readonly FiniteStateWord[],direction:"before"|"after",requiredGap:boolean,
  flags:string,nominal?:RegExp):MedicationConditionAffix{
 const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
 const alternatives="(?:"+surfaces.map(w=>escape(typeof w==="string"?w:w.surface)).join("|")+")",gap=requiredGap?"\\s+":"";
 const affix:MedicationConditionAffix=direction==="before"?{prefix:new RegExp("^"+alternatives+gap,flags),nominal}:{suffix:new RegExp(gap+alternatives+"$",flags),nominal};
 originalForms.set(affix,{surfaces,direction,requiredGap});return affix;
}
export function finiteAspectForms(aspects?:MedicationConditionAspects){
 const rows:Array<{surface:string;direction:"before"|"after";requiredGap:boolean;aspect:FindingAspect;plural?:true}>=[];
 if(aspects)for(const aspect of Object.keys(aspects) as FindingAspect[]){
  const item=aspects[aspect],forms=item&&originalForms.get(item);
  if(forms)for(const word of forms.surfaces)rows.push({...(typeof word==="string"?{surface:word}:word),direction:forms.direction,requiredGap:forms.requiredGap,aspect});
 }return rows;
}
/** The same declared affix selects a whole body and supplies its lexical extent. */
export function conditionAspectBody(body: string, affix?: MedicationConditionAffix): string | undefined {
  if (!affix) return undefined;
  let first = 0, last = body.length;
  if (affix.prefix) {
    const match = affix.prefix.exec(body);
    if (!match || match.index !== 0) return undefined;
    first = match[0].length;
  }
  if (affix.suffix) {
    const match = affix.suffix.exec(body.slice(first));
    if (!match) return undefined;
    last = first + match.index;
  }
  const nominal = body.slice(first, last);
  return !affix.nominal || affix.nominal.test(nominal) ? nominal.trim() : undefined;
}

const conditionAffixViews = new WeakMap<RegExp, RegExp>();
/** A lexical edge is matched at its selected origin, without scanning the suffix. */
export function conditionAffixEnd(pattern: RegExp, source: string, start: number): number | undefined {
  let matcher = conditionAffixViews.get(pattern);
  if (!matcher) {
    matcher = new RegExp(pattern.source.replace(/^\^/u, "").replace(/\$$/u, ""),
      pattern.flags.replace(/[gy]/gu, "") + "y");
    conditionAffixViews.set(pattern, matcher);
  }
  matcher.lastIndex = start;
  const match = matcher.exec(source);
  return match ? matcher.lastIndex : undefined;
}
