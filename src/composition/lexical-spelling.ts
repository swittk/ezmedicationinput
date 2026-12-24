import {isLoosePhraseSeparatorChar} from "../utils/character-classes";
import {ownData} from "./vocabulary";

/** A finite original row may govern its *own* spelling and the immediately
 * following lexical boundary. No callback, raw suffix or token vector is
 * available. A variable gap can contain many bytes but is traversed at most
 * once; string comparison is linear in this narrow evidence, never in the
 * number of possible phrase interpretations. */
export type SpellingMode="literal"|"fold-whitespace"|"optional-whitespace"|"loose-phrase"|"separated-words";
type Path=readonly string[];
type Field={readonly field:Path};
export interface SpellingDeclaration {
 readonly text:Path;readonly mode:SpellingMode|Field;readonly caseFold?:true;
 readonly extraWordSeparators?:readonly string[];
 /** Complete local dictionary entries which replace this weaker spelling basis. */
 readonly shadowedWords?:Iterable<string>;
 /** In a merged vocabulary, a row with the exact caller wording may own its
  * physical match. A row without that wording is the original fallback and
  * is admissible only outside the same immutable physical dictionary. */
 readonly originalOverlay?:true;readonly comparison?:"equal"|"different";
 readonly requirePrecedingGap?:Field;readonly requireFollowingGap?:Field;readonly followingPrefix?:Field;
 /** At the end of a real clause, a required word gap may instead be a
  * registered delimiter or the physical end of the token tape. */
 readonly followingStops?:readonly string[];
}
export interface FollowingSpelling {readonly gap:string;readonly token?:object}
declare const type:unique symbol;
export interface LiteralSpelling {readonly [type]:true}
interface Work {readonly steps:number;readonly needsFollowing:boolean;readonly needsPreceding:boolean;
 readonly bytes:"linear in the nominated spelling, row literal and declared physical gap/lookahead"}
const plans=new WeakMap<LiteralSpelling,{declaration:SpellingDeclaration;extra:ReadonlySet<string>;stops?:ReadonlySet<string>;shadowed?:ReadonlySet<string>;work:Work}>();
function path(keys:Path){
 if(!Array.isArray(keys)||keys.some(k=>typeof k!=="string"))throw TypeError("A stored lexical row field path is required");
 return Object.freeze(keys.slice());
}
const recognized=(mode:unknown):mode is SpellingMode=>mode==="literal"||mode==="fold-whitespace"||mode==="optional-whitespace"||mode==="loose-phrase"||mode==="separated-words";
export function literalSpelling(d:SpellingDeclaration):LiteralSpelling{
 if(typeof d.mode==="string"&&!recognized(d.mode))throw TypeError("Unknown lexical spelling mode");
 const field=(f:Field)=>Object.freeze({field:path(f.field)});
 const mode=typeof d.mode==="string"?d.mode:field(d.mode);
 const extra=new Set(d.extraWordSeparators??[]);
 for(const ch of extra)if(typeof ch!=="string"||ch.length!==1)throw TypeError("A one-unit explicit word separator is required");
 if(d.shadowedWords&&mode!=="separated-words")throw TypeError("A shadow vocabulary requires a fixed separated-word spelling");
 if(d.originalOverlay&&(!d.shadowedWords||d.comparison==="different"))throw TypeError("An original overlay requires an exact shadow vocabulary");
 const shadowed=d.shadowedWords?new Set(Array.from(d.shadowedWords,s=>wordKey(d.caseFold?s.toLowerCase():s,extra))):undefined;
 const declaration=Object.freeze({text:path(d.text),mode,caseFold:d.caseFold,comparison:d.comparison,originalOverlay:d.originalOverlay,
   requirePrecedingGap:d.requirePrecedingGap&&field(d.requirePrecedingGap),requireFollowingGap:d.requireFollowingGap&&field(d.requireFollowingGap),followingPrefix:d.followingPrefix&&field(d.followingPrefix)});
 const p=Object.freeze(Object.create(null)) as LiteralSpelling;
 const steps=7+(d.originalOverlay?2:0)+(d.followingStops?2:0)+declaration.text.length+(typeof mode==="string"?0:mode.field.length)+
   (declaration.requirePrecedingGap?.field.length??0)+(declaration.requireFollowingGap?.field.length??0)+(declaration.followingPrefix?.field.length??0);
 const stops=d.followingStops&&new Set(d.followingStops);
 plans.set(p,{declaration,extra,stops,shadowed,work:Object.freeze({steps,needsPreceding:!!d.requirePrecedingGap,needsFollowing:!!(d.requireFollowingGap||d.followingPrefix),
   bytes:"linear in the nominated spelling, row literal and declared physical gap/lookahead"})});
 return p;
}
function registered(p:LiteralSpelling){const plan=plans.get(p);if(!plan)throw TypeError("Not a registered lexical spelling declaration");return plan;}
export const spellingWork=(p:LiteralSpelling)=>registered(p).work;
// ECMAScript WhiteSpace + LineTerminator (including non-breaking spaces).
function space(s:string,i:number){const n=s.charCodeAt(i);return n>=9&&n<=13||n===32||n===160||n===0x1680||
  n>=0x2000&&n<=0x200a||n===0x2028||n===0x2029||n===0x202f||n===0x205f||n===0x3000||n===0xfeff;}
/** A complete physical spelling key, not a prefix or an input iterator.
 * Every code unit is visited once. The frozen installed shadow vocabulary
 * requires one membership lookup, independent of catalog size. */
function wordKey(s:string,extra:ReadonlySet<string>){
 let start=0,words:string[]|undefined;
 for(let i=0;i<s.length;i++)if(space(s,i)||extra.has(s[i])){
  if(start<i)(words??=[]).push(s.slice(start,i));else words??=[];
  start=i+1;
 }
 if(!words)return s;if(start<s.length)words.push(s.slice(start));return words.join(" ");
}
function equal(left:string,right:string,mode:SpellingMode,extra:ReadonlySet<string>):boolean{
 if(mode==="literal")return left===right;
 if(mode==="separated-words")return wordKey(left,extra)===wordKey(right,extra);
 if(mode==="loose-phrase"){
   // The original terminology normalizer treats punctuation and space as
   // one separator. Compare its word sequence without constructing strings.
   let i=0,j=0;const sep=(s:string,k:number)=>k<s.length&&isLoosePhraseSeparatorChar(s[k]);
   while(sep(left,i))i++;while(sep(right,j))j++;
   while(i<left.length&&j<right.length){
     if(left.charCodeAt(i)!==right.charCodeAt(j))return false;
     i++;j++;const a=i,b=j;
     while(sep(left,i))i++;while(sep(right,j))j++;
     if((a!==i)!==(b!==j)&&i<left.length&&j<right.length)return false;
   }
   return i===left.length&&j===right.length;
 }
 let i=0,j=0;
 while(j<right.length){
   if(space(right,j)){
     do{j++;}while(j<right.length&&space(right,j));
     const start=i;while(i<left.length&&space(left,i))i++;
     if(mode==="fold-whitespace"&&i===start)return false;
   }else if(i>=left.length||left.charCodeAt(i++)!==right.charCodeAt(j++))return false;
 }
 return i===left.length;
}
export function checkSpelling(p:LiteralSpelling,row:unknown,physicalText:string,following?:FollowingSpelling,precedingUnit?:string):boolean{
 const plan=registered(p),d=plan.declaration,target=ownData(row,d.text);
 const mode=typeof d.mode==="string"?d.mode:ownData(row,d.mode.field);
 if(!recognized(mode))return false;
 const actual=d.caseFold?physicalText.toLowerCase():physicalText;
 const shadow=plan.shadowed?.has(wordKey(actual,plan.extra))??false;
 if(d.originalOverlay?shadow!==(target!==undefined):shadow)return false;
 if(!d.originalOverlay||target!==undefined){
   if(typeof target!=="string"||equal(actual,d.caseFold?target.toLowerCase():target,mode,plan.extra)===(d.comparison==="different"))return false;
 }
 const needsPrior=d.requirePrecedingGap&&ownData(row,d.requirePrecedingGap.field);
 if(needsPrior!==undefined&&typeof needsPrior!=="boolean")return false;
 if(needsPrior&&(!precedingUnit||!space(precedingUnit,0)))return false;
 const needsGap=d.requireFollowingGap&&ownData(row,d.requireFollowingGap.field);
 if(needsGap!==undefined&&typeof needsGap!=="boolean")return false;
 if(needsGap&&(!following?.gap.length||!space(following.gap,0))){
   const next=following?.token;
   if(!plan.stops||!following||next&&!plan.stops.has(ownData(next,["original"]) as string))return false;
 }
 const prefix=d.followingPrefix&&ownData(row,d.followingPrefix.field);
 if(prefix!==undefined){
   if(typeof prefix!=="string"||!prefix||!following)return false;
   for(let i=0;i<following.gap.length;i++)if(!space(following.gap,i))return false;
   const next=ownData(following.token,["original"]);
   if(typeof next!=="string"||!next.startsWith(prefix))return false;
 }
 return true;
}
