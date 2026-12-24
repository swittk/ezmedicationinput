import {it,expect} from "vitest";
import {boundedPort,compileBoundedGrammar,deriveUnary,deriveBinary,lexicalVocabulary,tokenText,declaredLexical,lexRead} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
import {ParserState,type Token} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
const text=tokenText<Token>("lower");
function word(id:string,words:readonly string[]){const v=lexicalVocabulary<{words:readonly string[];tag:string},Token>([{words,tag:id}],r=>r.words,text);
 return boundedPort<{},string>(id,{},declaredLexical(v,{},lexRead("row","tag")));}
it.each([false,true])("adds only producers that can occupy the SAME original endpoint, without assuming different spellings or clipping long aliases (%s)",reverse=>{
 for(const overlap of [false,true]){
  const lead=Array<string>(41).fill("outside"),group=["abc","abc"];
  const other=overlap?(reverse?[...lead,...group]:[...group,...lead]):lead;
  const content=overlap?other:[...lead,...group];const s=(reverse?[...content,"end"]:["end",...content]).join(" ");
  const a=word("A",group),b=word("B",other),end=word("marker",["end"]);
  const holder=boundedPort<{},string>("holder",{}),root=boundedPort<{},string>("result",{});
  const rs=[a,b].map(input=>deriveUnary({id:"choose/"+input.id,input,out:holder,assign:{},selectedInputs:"left",realize:(_f,v)=>v.value}));
  const use=deriveBinary({id:"use",left:reverse?holder:end,right:reverse?end:holder,out:root,assign:{},selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value});
  const ports=[a,b,end],g=compileBoundedGrammar({lexicalPorts:ports,phraseRules:[...rs,use]},{requireLexicalWork:true});
  const t=tokenize(s),ctx={tokens:t,limit:t.length,state:new ParserState(s,t)},facts=originalReceipts(ports,ctx),chart=g.parse(t.length,facts,undefined,t,ctx);
  const evidence=g.sourceCertificate(t.length,facts,t,ctx).rows.find(r=>r.id===use.id)!;
  let peak=0;for(let point=0;point<=t.length;++point){let n=0;for(let q=0;q<=t.length;++q){const [i,j]=reverse?[q,point]:[point,q];
   if(i<j)n+=chart.at(holder,i,j).length;}peak=Math.max(peak,n);}
  expect(peak).toBe(overlap?2:1);expect(Number(reverse?evidence.leftBucket:evidence.rightBucket)).toBe(peak);
 }
});
