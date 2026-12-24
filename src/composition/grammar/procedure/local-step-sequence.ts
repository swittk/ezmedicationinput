import type {CompositionMember,CompositionProgram,ControlMarker,SelectedTokenSpan} from "../../domain";
import type {HpsgInstructionRelation,HpsgInstructionCoordination,HpsgInstructionFeature,HpsgInstructionDirective} from "../../../hpsg/signature";
import {AdviceRelation,type AdviceFrame} from "../../../types";

/** Repeated finite local instructions have no medication beneficiary. Preserve
 * a packed spine until the one selected group is published. Each written
 * Then or And connects the actual exterior Action occurrences, not nouns. */
interface Step {readonly p:CompositionProgram;readonly before?:{prior:Step;op:ControlMarker;span:SelectedTokenSpan}}
const spines=new WeakMap<CompositionProgram,Step>();
function materialize(last:Step):CompositionMember{
 const items:Step[]=[];for(let s:Step|undefined=last;s;s=s.before?.prior)items.push(s);
 const frames:AdviceFrame[]=[],directives:HpsgInstructionDirective[]=[],instructions:HpsgInstructionFeature[]=[],rels:HpsgInstructionRelation[]=[],coords:HpsgInstructionCoordination[]=[],spans:SelectedTokenSpan[]=[];
 const withholds:NonNullable<CompositionMember["synsem"]["valence"]["instructionWithholding"]>[number][]=[];
 const scopes:NonNullable<CompositionMember["synsem"]["cont"]["scopedAdministrations"]>=[];
 const conditionAntecedents:NonNullable<CompositionMember["synsem"]["valence"]["instructionConditionAntecedents"]>[number][]=[];
 const constraints:NonNullable<NonNullable<CompositionMember["synsem"]["valence"]["temporal"]>["constraints"]>[number][]=[];
 let prior:AdviceFrame|undefined;
 for(let i=items.length-1;i>=0;i--){const x=items[i],m=x.p.members[0],v=m.synsem.valence,fs=v.instructionActions!,first=fs[0],b=x.before;
  if(prior&&b){spans.push(b.span);
   if(b.op.kind==="then")rels.push({kind:AdviceRelation.Then,from:{action:prior,sourceRange:prior.span},to:{action:first,sourceRange:first.span},sourceRange:b.op.sourceRange});
   else coords.push({left:prior,right:first,coordination:"conjunction",sourceRange:b.op.sourceRange,...(b.op.listDelimiter?{implicit:true as const}:{})});}
  for(const a of fs)frames.push(a);for(const w of v.instructionWithholding??[])withholds.push(w);
  for(const a of v.instructionDirectives??[])directives.push(a);for(const a of v.instructions??[])instructions.push(a);
  for(const r of m.synsem.cont.instructionRelations??[])rels.push(r);for(const c of v.instructionCoordinations??[])coords.push(c);
  for(const g of m.synsem.cont.scopedAdministrations??[])scopes.push(g);for(const g of v.instructionConditionAntecedents??[])conditionAntecedents.push(g);
  for(const t of v.temporal?.constraints??[])constraints.push(t);for(const span of m.tokenSpans??[])spans.push(span);
  prior=fs[fs.length-1];
 }
 const first=items[items.length-1].p.members[0],final=items[0].p.members[0];
 return {key:[last],sourceRange:{start:first.sourceRange.start,end:final.sourceRange.end},tokenSpans:spans,
  temporalBoundary:{before:first.temporalBoundary?.before,after:final.temporalBoundary?.after},synsem:{
   head:{},valence:{instructionActions:frames,instructionOnlyActions:frames,instructionDirectives:directives,instructions,
    instructionConditionAntecedents:conditionAntecedents.length?conditionAntecedents:undefined,instructionCoordinations:coords,instructionWithholding:withholds.length?withholds:undefined,temporal:constraints.length?{constraints}:undefined},cont:{instructionRelations:rels,scopedAdministrations:scopes.length?scopes:undefined}}};
}
export function joinCare(l:CompositionProgram,r:CompositionProgram,op:ControlMarker,span:SelectedTokenSpan):CompositionProgram{
 const chain:Step={p:r,before:{prior:spines.get(l)??{p:l},op,span}};let chosen:CompositionMember[]|undefined;
 const p:CompositionProgram={key:[chain],get members(){return chosen??(chosen=[materialize(chain)]);},links:[]};
 spines.set(p,chain);return p;
}
