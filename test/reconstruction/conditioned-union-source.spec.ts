import {expect,it} from "vitest";
import {boundedPort,compileBoundedGrammar,declaredLexical,deriveBinary,deriveUnary,disjointUnion,lexRead,lexicalVocabulary,oneOf,slot,tokenText} from "../../src/composition/bounded";
import {is} from "../../src/composition/kernel";
import {originalReceipts} from "../../src/composition/registered-source";
import {tokenize} from "../../src/parser";
import {ParserState,type Token} from "../../src/parser-state";

function originalUnion(width:number,reverse=false){
 const bits=oneOf(false,true),words=tokenText<Token>("lower"),first=Array<string>(width).fill("alpha");
 const rows=[{words:first,a:true,b:false,tag:"A"},{words:["beta"],a:false,b:true,tag:"B"}],table=lexicalVocabulary(rows,r=>r.words,words);
 const p=boundedPort<{a:boolean;b:boolean},string>("test.atom-or-group",{a:bits,b:bits},declaredLexical(table,{a:lexRead("row","a"),b:lexRead("row","b")},lexRead("row","tag")));
 const stop=boundedPort<{},string>("test.stop",{},declaredLexical(lexicalVocabulary(["gamma"],r=>[r],words),{},lexRead("row")));
 const closed=boundedPort<{},string>("test.closed",{}),out=boundedPort<{},string>("test.done",{});
 const both=[is(slot(p,"a"),true),is(slot(p,"b"),true)],un=disjointUnion({id:"test.group",port:p,selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value});
 const c=deriveUnary({id:"test.complete-group",input:p,out:closed,requires:both,assign:{},selectedInputs:"left",realize:(_f,l)=>l.value});
 const end=deriveBinary({id:"test.end",left:p,right:stop,out,leftRequires:both,assign:{},selectedInputs:"left",realize:(_f,l)=>l.value});
 const rules=[un,c,end],ports=[p,stop],grammar=compileBoundedGrammar({lexicalPorts:ports,phraseRules:reverse?rules.reverse():rules},{requireLexicalWork:true});
 return (s:string)=>{const tokens=tokenize(s,{}),ctx={tokens,limit:tokens.length,state:new ParserState(s,tokens),dateSpans:[]},facts=originalReceipts(ports,ctx);
  const chart=grammar.parse(tokens.length,facts,undefined,tokens,ctx),cert=grammar.sourceCertificate(tokens.length,facts,tokens,ctx);
  return {width:Number(cert.global.find(x=>x.port===closed.id)?.finiteSourceWidth),factor:Number(cert.rows.find(x=>x.id===end.id)?.pairFactor),at:(i:number,j:number)=>chart.at(out,i,j)[0]?.value};};
}
it.each([false,true])("counts actual lexical seeds for a combined union, independent of declaration order (%s)",reverse=>{
 const run=originalUnion(1,reverse),s=Array(25).fill("alpha beta gamma").join(" "),v=run(s);
 for(let i=0;i<75;i+=3)expect(v.at(i,i+3)).toBe("AB");
 expect(v.factor).toBeGreaterThanOrEqual(1);expect(v.width).toBeGreaterThanOrEqual(2);
 expect(run("alpha alpha gamma").at(0,3)).toBeUndefined();
});
it("retains the complete extent of a genuine configured multiword original with another disjoint original",()=>{
 const n=43,run=originalUnion(n),v=run(Array(n).fill("alpha").join(" ")+" beta gamma");
 expect(v.at(0,n+2)).toBe("AB");expect(v.factor).toBeGreaterThanOrEqual(1);expect(v.width).toBeGreaterThanOrEqual(n+1);
});
