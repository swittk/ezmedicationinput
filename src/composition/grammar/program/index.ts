import {isTerminalDelimiter} from "./terminal";
import type {GrammarFamily} from "../../family";
import { tokenBoundaryAtOrAfter } from "../../../lexer/lex";
import { paired,preserveScope,type Enclosure } from "./delimiters";
import { boundary, term, completeTerm, termFrontier, localGroup } from "./term";
import { appendGroup } from "./sequence";
import { lexeme, unary, binary } from "../../kernel";
import { memberPort, markerPort, programPort, closedProgramPort, type ControlMarker } from "../../domain";
import type { CompositionSourceContext } from "../../source-context";
import { coordinationConnectorKind, sequenceConnectorEnd, HARD_SEGMENT_BOUNDARY_TOKENS, normalizeTokenLower } from "../../../hpsg/lexical-classes";
export const programLexicalPorts = [markerPort,paired];
export function markerLexicalReceipts(context: CompositionSourceContext) {
  const result = [];
  const tokens = context.tokens, reported=new Set<Enclosure>();
  for (let i = 0; i < context.limit; i++) {
    const first = tokens[i];
    // A locale split can replace one endpoint token. The retained original
    // pair already names BOTH source boundaries; never infer one from spacing.
    for(const receipt of [first.parenthesis,first.closingParenthesis])if(receipt&&!reported.has(receipt)){
      reported.add(receipt);
      const start=tokenBoundaryAtOrAfter(tokens,"sourceStart",receipt.start),end=tokenBoundaryAtOrAfter(tokens,"sourceEnd",receipt.end,start);
      if(end<tokens.length&&tokens[start].sourceStart===receipt.start&&tokens[end].sourceEnd===receipt.end)
        result.push(lexeme(paired,start,end+1,receipt,receipt));
    }
    const word = normalizeTokenLower(first), order = sequenceConnectorEnd(tokens, i);
    const coordination = coordinationConnectorKind(word);
    const terminal = isTerminalDelimiter(first.original);
    const kind: ControlMarker["kind"] | undefined = order !== undefined ? "then" :
      coordination === "conjunction" ? "and" : coordination === "disjunction" ? "or" :
      terminal || HARD_SEGMENT_BOUNDARY_TOKENS.has(word) || first.original === "," || first.original === "，" || first.original === ";" ? "boundary" : undefined;
    if (!kind) continue;
    const end = order ?? i + 1, last = tokens[end - 1];
    const sourceRange = { start: first.sourceStart, end: last.sourceEnd };
    const value: ControlMarker = { kind, sourceRange, key: [kind, first, last],
      ...(kind === "boundary" && terminal ? { terminal: true as const } : {}),
      ...(first.original === "," || first.original === "，" ? { listDelimiter: true as const } : {}) };
    result.push(lexeme(markerPort, i, end, value, first));
  }
  return result;
}
export const programRules = [
  // A punctuation delimiter may introduce an independently authored overt
  // connective. The latter alone contributes its semantic scope and endpoints.
  binary({id:"program.punctuated-connective",left:markerPort,right:markerPort,out:markerPort,
    apply:({value:a},{value:b})=>a.kind==="boundary" && !a.terminal && b.kind!=="boundary" &&
      b.sourceRange.start>a.sourceRange.start ? {...b,key:[a,b]} : undefined}),
  unary({id:"program.member",input:memberPort,out:term,
    apply:m=>({last:m.value,measured:!!m.value.administration,exclusive:false}),realize:(_f,m)=>({key:m.value.key,members:[m.value],links:[]})}),
  unary({id:"program.closed-group",input:closedProgramPort,out:term,
    apply:p=>localGroup(p.value),realize:(_f,p)=>p.value}),
  unary({id:"program.seal-local-atom",input:term,out:completeTerm,apply:t=>t.value,realize:(_f,t)=>t.value}),
  unary({id:"program.local-term",input:completeTerm,out:programPort,apply:t=>termFrontier(t.value),realize:(_f,t)=>t.value}),
  binary({id:"program.independent-marker",left:programPort,right:markerPort,out:boundary,atStart:true,scopes:preserveScope,
    apply:(_p,m)=> m.value.kind==="boundary"&&!m.value.listDelimiter?m.value:undefined,
    realize:(_facet,p,m)=>({program:p.value,marker:m.value})}),
  binary({id:"program.independent-term",left:boundary,right:completeTerm,out:programPort,atStart:true,scopes:preserveScope,
    apply:(_b,t)=>termFrontier(t.value),
    realize:(_facet,{value:{program,marker}},t)=>appendGroup(program,t.value,{kind:"independent",implicit:true,sourceRange:marker.sourceRange},marker.key)}),
  binary({id:"program.terminal-delimiter",left:programPort,right:markerPort,out:programPort,atEnd:true,
    apply:(p,m)=>m.value.terminal?p.value:undefined,realize:(_facet,p)=>p.value})
];

export const programGrammar: GrammarFamily = {lexicalPorts:programLexicalPorts, lexicalReceipts:markerLexicalReceipts, phraseRules:programRules};
