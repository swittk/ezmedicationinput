import {expect,it} from "vitest";
import {boundedPort,compileBoundedGrammar,deriveBinary,lexicalVocabulary,tokenText,declaredLexical,lexRead} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
import {ParserState,type Token} from "../../src/parser-state";import {tokenize} from "../../src/parser";
const spelling=tokenText<Token>("lower");
function original(id:string,rows:{words:string[];label:string}[]){const v=lexicalVocabulary(rows,r=>r.words,spelling);return boundedPort<{},string>(id,{},declaredLexical(v,{},lexRead("row","label")));}
const long=Array<string>(43).fill("alpha");
const a=original("test.first",[{words:["alpha"],label:"ordinary"},{words:long,label:"wide"}]);
const b=original("test.second",[{words:["beta"],label:"B"},{words:["beta","delta"],label:"BD"}]);
const end=original("test.end",[{words:["done"],label:"!"}]);
const q=boundedPort<{},string>("test.qualified",{}),out=boundedPort<{},string>("test.utterance",{});
const rules=[deriveBinary({id:"test.adjacent",left:a,right:b,out:q,assign:{},selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value}),
 deriveBinary({id:"test.publish",left:q,right:end,out,assign:{},selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value})],lexicalPorts=[a,b,end];
it.each([false,true])("requires a physically possible split, never just a shared word or an arbitrary maximum (%s)",reverse=>{
 const g=compileBoundedGrammar({lexicalPorts,phraseRules:reverse?rules.slice().reverse():rules},{requireLexicalWork:true});
 for(const [s,label] of [["alpha elsewhere beta done",undefined],["beta alpha done",undefined],
   ["alpha beta done","ordinaryB!"],["alpha beta delta done","ordinaryBD!"],[long.join(" ")+" beta done","wideB!"]] as const){
  const tokens=tokenize(s),ctx={tokens,limit:tokens.length,state:new ParserState(s,tokens)},facts=originalReceipts(lexicalPorts,ctx);
  const cert=g.sourceCertificate(tokens.length,facts,tokens,ctx),row=cert.rows.find(r=>r.id==="test.publish")!;
  const chart=g.parse(tokens.length,facts,undefined,tokens,ctx);expect(chart.best(out)?.value,s).toBe(label);
  let max=0;for(let j=1;j<=tokens.length;j++){let n=0;for(let i=0;i<j;i++)n+=chart.at(q,i,j).length;max=Math.max(max,n);}
  expect(Number(row.leftBucket),s).toBeGreaterThanOrEqual(max);
  if(label===undefined)expect(row.leftBucket).toBe("0");else expect(max).toBeGreaterThan(0);
 }
});
