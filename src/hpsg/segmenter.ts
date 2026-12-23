import type {SelectedSourceText} from "../types";
import {memberSigns, type HpsgUtteranceMember} from "./utterance-model";

export const EXCERPT_SEPARATOR=" … ";

export interface HpsgSigSegment extends SelectedSourceText {
  /** A trailing duration on the next heterogeneous dose applies to this sibling too. */
  inheritTrailingDurationFromNext?: boolean;
}

/** Use the selected physical tokens, not every word in their enclosing range.
 * Each run is a verbatim substring, preserving original whitespace/punctuation.
 * No language lookup or second interpretation is involved. */
export function selectedMemberSource(input:string,member:HpsgUtteranceMember):HpsgSigSegment {
  const {start,end}=member.sourceRange,tokens=memberSigns.get(member)?.tokens;
  if(tokens?.length){
    let first=0;
    let fragments: {start:number;end:number;text:string}[]|undefined;
    for(let i=1;i<tokens.length;i++){
      if(tokens[i].index===tokens[i-1].index+1)continue;
      const start=tokens[first].sourceStart,end=tokens[i-1].sourceEnd;
      (fragments??=[]).push({start,end,text:input.slice(start,end)});first=i;
    }
    if(fragments){
      const start=tokens[first].sourceStart,end=tokens[tokens.length-1].sourceEnd;
      fragments.push({start,end,text:input.slice(start,end)});
      return {start:fragments[0].start,end,text:fragments.map(v=>v.text).join(EXCERPT_SEPARATOR),fragments};
    }
  }
  return {start,end,text:input.slice(start,end)};
}
