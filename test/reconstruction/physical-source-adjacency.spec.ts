import {isOneOf} from "../../src/composition/kernel";
import {expect,it} from "vitest";
import {boundedPort,compileBoundedGrammar,deriveUnary,deriveBinary,oneOf,slot,literal,fromLeft,lexicalVocabulary,tokenText,declaredLexical,lexRead} from "../../src/composition/bounded";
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

it.each([[false,false],[false,true],[true,false],[true,true]])("disjoint unary partitions retain the discriminating slot even when other projections coincide (%s,%s)",(overlap,collapse)=>{
 const rows=[{key:"A",id:0},{key:"B",id:collapse?0:1},{key:"C",id:collapse?0:2}],table=lexicalVocabulary<typeof rows[number],Token>(rows,()=>["head"],spelling);
 const key=oneOf("A","B","C"),id=oneOf(0,1,2),tag=boundedPort<{key:string;id:number},number>("test.tagged-original",{key,id},declaredLexical(table,{key:lexRead("row","key"),id:lexRead("row","id")},lexRead("row","id")));
 const p=boundedPort<{side:string;id:number},number>("test.classed",{side:oneOf("x","y"),id});
 const rs=[["x",["A","B"]],["y",overlap?["B","C"]:["C"]]] as const;
 const siblings=rs.map(([name,allowed])=>deriveUnary({id:"test.branch/"+name,input:tag,out:p,requires:[isOneOf(slot(tag,"key"),...allowed)],assign:{side:literal(name),id:fromLeft("id")},selectedInputs:"left",realize:(_f,i)=>i.value}));
 const use=deriveBinary({id:"test.inspect-partition",left:p,right:end,out,assign:{},selectedInputs:"left",realize:(_f,i)=>String(i.value)});
 const ports=[tag,end],g=compileBoundedGrammar({lexicalPorts:ports,phraseRules:[...siblings,use]},{requireLexicalWork:true}),t=tokenize("head done"),ctx={state:new ParserState("head done",t),tokens:t,limit:t.length},facts=originalReceipts(ports,ctx);
 const got=g.parse(t.length,facts,undefined,t,ctx).at(p,0,1);
 expect(got.map(o=>o.value).sort()).toEqual(collapse?[0,0]:overlap?[0,1,1,2]:[0,1,2]);
 expect(Number(g.sourceCertificate(t.length,facts,t,ctx).rows.find(r=>r.id===use.id)!.leftBucket)).toBeGreaterThanOrEqual(got.length);
});
