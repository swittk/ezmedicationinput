/** Parse-local lexicographic order of immutable proof descriptions. A rank is
 * (preference,local,left,right); ids provide equality only, never priority.
 * Children already belong to this tree. AVL rotations preserve their relative
 * in-order positions. New descriptions therefore compare exactly by two existing
 * child positions without walking their proof trees. For R distinct descriptions
 * insertion costs O(log²(R+1)) tree steps; comparison costs O(log(R+1)).
 * Comparing local strings is charged separately by the bytes inspected. */
export interface RankInput {
  readonly preference?:string; readonly local:string; readonly left?:Rank; readonly right?:Rank;
}
export interface Rank extends RankInput {
  readonly id:number; readonly preference:string;
  lo?:Rank; hi?:Rank; parent?:Rank; placed?:true; height:number; size:number;
}
export interface RankWork {rankNodes:number;rankComparisons:number;rankTreeSteps:number}
const height=(x:Rank|undefined)=>x?.height??0;
const size=(x:Rank|undefined)=>x?.size??0;
export function proofOrder(work:RankWork) {
  let root:Rank|undefined;
  const cache=new Map<string,Rank>();
  function ordinal(x:Rank) {
    let n=size(x.lo);
    while(x.parent){work.rankTreeSteps++;if(x===x.parent.hi)n+=size(x.parent.lo)+1;x=x.parent;}
    return n;
  }
  function positions(a:Rank|undefined,b:Rank|undefined){
    return a===b?0:!a?-1:!b?1:ordinal(a)-ordinal(b);
  }
  function compare(a:Rank|undefined,b:Rank|undefined) {
    work.rankComparisons++;
    if(a===b||!a||!b)return a===b?0:a?1:-1;
    if(a.preference!==b.preference)return a.preference<b.preference?-1:1;
    if(a.local!==b.local)return a.local<b.local?-1:1;
    const x=a.left!==b.left?a.left:a.right,y=a.left!==b.left?b.left:b.right;
    ensure(x);ensure(y);return positions(x,y);
  }
  function refresh(x:Rank){x.height=Math.max(height(x.lo),height(x.hi))+1;x.size=size(x.lo)+size(x.hi)+1;}
  function rotate(x:Rank,towardsRight:boolean):Rank{
    const y=(towardsRight?x.lo:x.hi)!, p=x.parent;
    if(towardsRight){x.lo=y.hi;if(x.lo)x.lo.parent=x;y.hi=x;}
    else {x.hi=y.lo;if(x.hi)x.hi.parent=x;y.lo=x;}
    x.parent=y;y.parent=p;
    if(!p)root=y;else if(p.lo===x)p.lo=y;else p.hi=y;
    refresh(x);refresh(y);return y;
  }
  function intern(q:RankInput):Rank {
    const preference=q.preference??"";
    const key=(q.left?.id??0)+":"+(q.right?.id??0)+":"+preference.length+":"+preference+q.local;
    const prior=cache.get(key);if(prior)return prior;
    const n:Rank={id:++work.rankNodes,preference,local:q.local,left:q.left,right:q.right,height:1,size:1};
    cache.set(key,n);return n;
  }
  // Most genuinely different meanings compare at the local term, and equal
  // ranked histories compare by exact interning. Build the order tree only
  // when distinct child terms genuinely require a positional comparison.
  // This postorder pass visits at most two child edges per installed node.
  function ensure(n:Rank|undefined){
    if(!n||n.placed)return;
    const pending=[n];
    while(pending.length){
      const current=pending[pending.length-1];work.rankTreeSteps++;
      if(current.placed){pending.pop();continue;}
      if(current.left&&!current.left.placed){pending.push(current.left);continue;}
      if(current.right&&!current.right.placed){pending.push(current.right);continue;}
      place(current);current.placed=true;pending.pop();
    }
  }
  function place(n:Rank){
    let p=root;
    while(p){work.rankTreeSteps++;
      const delta=n.preference!==p.preference?(n.preference<p.preference?-1:1):
        n.local!==p.local?(n.local<p.local?-1:1):positions(n.left,p.left)||positions(n.right,p.right);
      if(delta<0){if(p.lo){p=p.lo;continue;}p.lo=n;}else{if(p.hi){p=p.hi;continue;}p.hi=n;}
      n.parent=p;break;
    }
    if(!p)root=n;
    while(p){work.rankTreeSteps++;refresh(p);
      if(height(p.lo)-height(p.hi)>1){
        if(height(p.lo!.hi)>height(p.lo!.lo))rotate(p.lo!,false);
        p=rotate(p,true);
      }else if(height(p.hi)-height(p.lo)>1){
        if(height(p.hi!.lo)>height(p.hi!.hi))rotate(p.hi!,true);
        p=rotate(p,false);
      }
      p=p.parent;
    }

  }
  return {intern,compare};
}

/** Convention: negative means left wins. Coverage of selected caller originals
 * outranks ordinary production scores; neither changes grammatical eligibility.
 * Used by both ordinary packed deduction and alternative series selection. */
export function compareSelectedSources(a:number,b:number,scoreA:number,scoreB:number){
 return b-a || scoreB-scoreA;
}
