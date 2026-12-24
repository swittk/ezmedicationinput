import { signFeatureStructure } from "../hpsg/feature-structure";
import { memberSigns, type HpsgUtteranceMember } from "../hpsg/utterance-model";
import type { HpsgSign, HpsgSynsem } from "../hpsg/signature";
import type { CompositionSourceContext } from "./source-context";
import type { Constituent } from "./kernel";
import type { CompositionProgram,SelectedTokenSpan } from "./domain";

/** Union one selected residual interval with the selected member's own
 * source intervals. An interposed or fronted qualifier does not truncate
 * the real argument after it; the same source token is never emitted twice. */
function withInterval(base:readonly SelectedTokenSpan[],extra:SelectedTokenSpan):readonly SelectedTokenSpan[]{
 let i=0;while(i<base.length&&base[i].end<extra.start)i++;
 if(i===base.length)return [...base,extra];
 if(base[i].start<=extra.start&&base[i].end>=extra.end)return base;
 let start=extra.start,end=extra.end,j=i;
 while(j<base.length&&base[j].start<=end){start=Math.min(start,base[j].start);end=Math.max(end,base[j].end);j++;}
 return [...base.slice(0,i),{start,end},...base.slice(j)];
}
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
  const {members,links} = selected.value;
  if (members.length === 1 && !links.length && !members[0].choice && !members[0].phase)
    {
      const {synsem:s,residual}=members[0];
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
    const local=item.residual;
    const base=item.tokenSpans;
    const pos=local&&base?withInterval(base,{start:local.delimiterStart??local.tokens.start,end:local.tokens.end}):base;
    const sourceRange=local?{start:Math.min(item.sourceRange.start,local.range.start),end:Math.max(item.sourceRange.end,local.range.end)}:item.sourceRange;
    const start = pos?pos[0].start:lowerBound(sourceRange.start,true),end=pos?pos[pos.length-1].end:lowerBound(sourceRange.end,false);
    const synsem=local?.review?{...item.synsem,valence:{...item.synsem.valence,unresolvedAdministrationScope:local.review}}:item.synsem;
    const member:HpsgUtteranceMember={synsem,sourceRange,phase:item.phase??0,choice:item.choice,allowance:item.allowance};
    const sign=carrier(synsem,start,end,"clause-sign",!!item.uncoded,pos);
    if(local){sign.uncodedSourceRanges=[local.range];sign.consumedTokenIndices=sign.tokens.filter(t=>t.sourceEnd<=local.range.start||t.sourceStart>=local.range.end).map(t=>t.index);}
    output.push(member);memberSigns.set(member,sign);
  }
  const whole=carrier({head:{},valence:{},cont:{ utterance:{members:output,links} }},selected.start,selected.end,"utterance-phrase");
  // Original partitions are disjoint. Exclude their raw positions from
  // clinical evidence on the root as well as on each individual member.
  const ranges=[];for(const m of members){if(m.uncoded)ranges.push(m.sourceRange);if(m.residual)ranges.push(m.residual.range);}
  if(ranges.length){whole.uncodedSourceRanges=ranges;let k=0;whole.consumedTokenIndices=[];
    for(const t of whole.tokens){while(k<ranges.length&&t.sourceStart>=ranges[k].end)k++;
      if(k===ranges.length||t.sourceEnd<=ranges[k].start)whole.consumedTokenIndices.push(t.index);}
  }
  return whole;
}
