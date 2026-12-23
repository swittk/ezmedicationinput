import type {CanonicalInstructionGraph} from "./types";
type G=Pick<CanonicalInstructionGraph,"sourceText"|"sourceOffset"|"sourceParts">;
type Parts=NonNullable<G["sourceParts"]>;
export type SourceView=Pick<string,"slice"|"indexOf"|"length"|"charAt">;
/** First piece whose original end is greater than the given character position. */
function firstPiece(parts:Parts,start:number):number{
 let lo=0,hi=parts.length;
 while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(parts[mid].end<=start)lo=mid+1;else hi=mid;}
 return lo;
}
export function containsGraphSource(g:G,start:number,end:number):boolean{
 if(end<start)return false;
 if(g.sourceParts){const a=g.sourceParts,i=firstPiece(a,start),p=a[i];
   return !!p&&p.start<=start&&end<=p.end||start===end&&i>0&&a[i-1].end===start;}
 const base=g.sourceOffset??0;return start>=base&&end<=base+g.sourceText.length;
}
export function graphBlank(g:G,start:number,end:number):boolean{
 return containsGraphSource(g,start,end)&&!graphSource(g).slice(start,end).trim();
}
/** Raw character positions remain absolute; neither a neighboring action nor
 * a display separator can satisfy a request for original text. */
export function graphSource(g:G,lower=false):SourceView{
 const t=g.sourceText,base=g.sourceOffset??0,a=g.sourceParts,fold=(s:string)=>lower?s.toLocaleLowerCase("en"):s;
 if(!a&&!base)return fold(t);
 const length=a?.length?a[a.length-1].end:base+t.length;
 const slice=(start=base,end=length):string=>{
   if(!containsGraphSource(g,start,end)||start===end)return "";
   if(!a)return fold(t.slice(start-base,end-base));
   const p=a[firstPiece(a,start)],off=p.textOffset-p.start;
   return fold(t.slice(start+off,end+off));
 };
 return {length,slice,charAt:(i:number)=>slice(i,i+1),indexOf:(needle:string,start=base)=>{
   if(!a){const i=fold(t).indexOf(needle,Math.max(0,start-base));return i<0?-1:base+i;}
   for(let j=firstPiece(a,start);j<a.length;j++){
     const p=a[j],piece=fold(t.slice(p.textOffset,p.textOffset+p.end-p.start)),
       i=piece.indexOf(needle,Math.max(0,start-p.start));
     if(i>=0)return p.start+i;
   }return -1;
 }};
}
