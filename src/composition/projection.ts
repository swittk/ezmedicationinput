import { signFeatureStructure } from "../hpsg/feature-structure";
import { memberSigns, type HpsgUtteranceMember } from "../hpsg/utterance-model";
import type { HpsgSign, HpsgSynsem } from "../hpsg/signature";
import type { CompositionSourceContext } from "./source-context";
import type { Constituent } from "./kernel";
import type { CompositionProgram,SelectedTokenSpan } from "./domain";

/** Mechanical adapter for the existing canonical/FHIR boundary. Only an
 * actually selected complete program reaches here. No grammar, reparsing or
 * choice of semantic owners occurs while converting the carrier. */
export function projectProgram(context: CompositionSourceContext, selected: Constituent<CompositionProgram>): HpsgSign {
  function carrier(synsem: HpsgSynsem, start: number, end: number, type: HpsgSign["type"],uncoded=false,positions?:readonly SelectedTokenSpan[]): HpsgSign {
    const tokens = positions?[]:context.tokens.slice(start,end);
    if(positions)for(const span of positions)for(let i=span.start;i<span.end;i++)tokens.push(context.tokens[i]);
    return { type, span: {start,end}, tokens, synsem, fs: signFeatureStructure(type,synsem),
      ...(uncoded&&tokens.length?{uncodedSourceRanges:[{start:tokens[0].sourceStart,end:tokens[tokens.length-1].sourceEnd}]}:{}),
      consumedTokenIndices: uncoded?[]:tokens.map(token=>token.index), evidence: [], score: selected.score };
  }
  const {members,links,residual} = selected.value;
  if (members.length === 1 && !links.length && !members[0].choice && !members[0].phase)
    {
      const s=members[0].synsem;
      const sign=carrier(residual?.review?{...s,valence:{...s.valence,unresolvedAdministrationScope:residual.review}}:s,selected.start,selected.end,"clause-sign",!!members[0].uncoded);
      if(residual){
        sign.uncodedSourceRanges=[residual.range];
        sign.consumedTokenIndices=sign.tokens.filter((_,i)=>i+selected.start<residual.tokens.start||i+selected.start>=residual.tokens.end).map(t=>t.index);
      }
      return sign;
    }
  const output: HpsgUtteranceMember[] = [];
  const tokens = context.tokens;
  // Alternatives may share source tokens. Each member retains its own receipt.
  function lowerBound(offset: number, byEnd: boolean) {
    let lo = selected.start, hi = selected.end;
    while (lo < hi) {
      const mid = lo + ((hi - lo) >>> 1);
      if (byEnd ? tokens[mid].sourceEnd <= offset : tokens[mid].sourceStart < offset) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  for (const item of members) {
    const local=residual?.owner===item?residual:undefined;
    const base=item.tokenSpans;
    const pos=local&&base?[...base,{start:local.delimiterStart??local.tokens.start,end:local.tokens.end}]:base;
    const start = pos?pos[0].start:lowerBound(item.sourceRange.start,true),
      end = pos?pos[pos.length-1].end:local?.tokens.end??lowerBound(item.sourceRange.end,false);
    const synsem=local?.review?{...item.synsem,valence:{...item.synsem.valence,unresolvedAdministrationScope:local.review}}:item.synsem;
    const member:HpsgUtteranceMember={synsem,sourceRange:local?{start:item.sourceRange.start,end:local.range.end}:item.sourceRange,phase:item.phase??0,choice:item.choice};
    const sign=carrier(synsem,start,end,"clause-sign",!!item.uncoded,pos);
    if(local){sign.uncodedSourceRanges=[local.range];sign.consumedTokenIndices=sign.tokens.filter(t=>t.sourceEnd<=local.range.start||t.sourceStart>=local.range.end).map(t=>t.index);}
    output.push(member);memberSigns.set(member,sign);
  }
  const whole=carrier({head:{},valence:{},cont:{ utterance:{members:output,links} }},selected.start,selected.end,"utterance-phrase");
  // Original partitions are disjoint. Exclude their raw positions from
  // clinical evidence on the root as well as on each individual member.
  const ranges=members.filter(m=>m.uncoded).map(m=>m.sourceRange);if(residual)ranges.push(residual.range);
  if(ranges.length){whole.uncodedSourceRanges=ranges;let k=0;whole.consumedTokenIndices=[];
    for(const t of whole.tokens){while(k<ranges.length&&t.sourceStart>=ranges[k].end)k++;
      if(k===ranges.length||t.sourceEnd<=ranges[k].start)whole.consumedTokenIndices.push(t.index);}
  }
  return whole;
}
