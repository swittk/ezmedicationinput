import {isDeepStrictEqual} from "node:util";
import {lexInput as lex} from "../src/lexer/lex";
import {spellingKey} from "../src/lexer/spelling-key";
export const spellings = new Map<string,ReturnType<typeof lex>>();
export const lexInput: typeof lex = (surface,options) => {
  const rows=lex(surface,options), id=spellingKey(surface,options);
  if(id!==undefined){
    if(spellings.has(id)&&!isDeepStrictEqual(spellings.get(id),rows)) throw Error("Conflicting vocabulary "+id);
    spellings.set(id,rows);
  }
  return rows;
};
