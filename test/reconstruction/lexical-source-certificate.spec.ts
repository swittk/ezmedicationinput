import {it,expect} from "vitest";
import {boundedPort,lexicalVocabulary,functionalSource,endingSource,mappedLexical} from "../../src/composition/bounded";
import {assertOriginalLexicalSources,lexicalSourceCertificate} from "../../src/composition/source-certificate";
it("requires an engine-licensed bounded original endpoint AND a sealed interpretation",()=>{
 const finite=lexicalVocabulary(["a","a b"],row=>row.split(" "));
 const classify=(row:string)=>({facet:{},value:row});
 const a=boundedPort<{},string>("alias",{},mappedLexical(finite,m=>classify(m.row)));
 const b=boundedPort<{},string>("start",{},mappedLexical(functionalSource<string,string>((x,i)=>({end:i+1,row:x[i]})),m=>classify(m.row)));
 const c=boundedPort<{},string>("end",{},mappedLexical(endingSource<string,string>((x,i)=>({start:i-1,row:x[i-1]})),m=>classify(m.row)));
 expect(()=>assertOriginalLexicalSources([a,b,c])).not.toThrow();
 expect(lexicalSourceCertificate([a,b,c]).map(x=>[x.maxWidth,x.perStart,x.perEnd])).toEqual([[2,2,1],[null,1,null],[null,null,1]]);
 for(const pseudo of [boundedPort("claimed-unit",{},{lexical:"unit"}),boundedPort("unmapped-row",{},{lexical:finite})])
  expect(()=>assertOriginalLexicalSources([a,pseudo])).toThrow(pseudo.id);
});
