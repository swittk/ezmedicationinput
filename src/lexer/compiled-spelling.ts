import {lexInput as liveLex} from "./lex";
import {spellingKey} from "./spelling-key";
import type {LexToken} from "./token-types";

type Field = readonly [name:string, value:"undefined"|"surface"|"slice"|"value"];
type Row = readonly [shape:number, ...values:unknown[]];
type Layout = readonly (readonly Field[])[];

/** Lossless compact form of the stock dictionary lexer’s own tokens.
 * Consumers never blend these values with patient tokens. */
export function unpackSpelling(fields:Layout,rows:readonly Row[],surface:string):LexToken[] {
  return rows.map(row=>{
    const token:Record<string,unknown>={};
    let i=1;
    for(const [name,kind] of fields[row[0]]){
      token[name]=kind==="undefined"?undefined:kind==="surface"?surface:
        kind==="slice"?surface.slice(row[i++] as number,row[i++] as number):row[i++];
    }
    return token as unknown as LexToken;
  });
}

export function compiledSpellingLexer(fields:Layout,table:Readonly<Record<string,readonly Row[]>>):typeof liveLex {
  return (surface,options)=>{
    const key=spellingKey(surface,options),rows=key===undefined?undefined:table[key];
    return rows?unpackSpelling(fields,rows,surface):liveLex(surface,options);
  };
}
