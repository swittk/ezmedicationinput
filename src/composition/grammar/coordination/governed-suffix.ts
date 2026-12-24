import {boundedPort,deriveBinary,deriveUnary,fromLeft,oneOf,slot,literal,fromRight} from "../../bounded";
import {shapes} from "../../shape";
import {is,type Port} from "../../kernel";
import {clinicalSourceRegion} from "../program/source-region";
import type {GrammarFamily} from "../../family";
import type {ControlMarker} from "../../domain";

/** The original right boundary establishes the closed domain end and,
 * where declared, the nearest original site of each exterior class. Only the first operand's overt license is live; the selected chain
 * and all individual owner identities are deferred. A connector that cannot
 * share its governor needs a separately licensed right operand. */
export type OvertLicense={licensed:boolean};
export type SuffixOperator={requiresOvert:boolean};
export function governedSuffix<T>(name:string,item:Port<OvertLicense,T>,marker:Port<SuffixOperator,ControlMarker>,
 join:(l:T,op:ControlMarker,r:T)=>T,
 localLicense?:{readonly governor:Port<{},T>;readonly marker:Port<{},ControlMarker>},region=clinicalSourceRegion.suffix,
   shareableRight?:Port<OvertLicense,{m:ControlMarker;r:T}>,
   dependent?:{readonly operand:Port<{},T>;readonly license:Port<{},T>}){
 const layout={licensed:oneOf(false,true)};
 const end=boundedPort<OvertLicense,T>(name+".terminal",layout);
 const group=boundedPort<OvertLicense,T>(name+".group",layout);
 const open=boundedPort<{}, {m:ControlMarker;r:T}>(name+".operator",{});
 const gate=shapes.get(marker)!.layout.requiresOvert;const modes=gate.kind==="finite"?gate.values:[];
 const rules:GrammarFamily["phraseRules"][number][]=[
  ...[item,group].map(p=>deriveUnary({id:name+".suffix/"+p.id,input:p,out:end,fromRegion:region,assign:{licensed:fromLeft("licensed")},selectedInputs:"left",realize:(_f,l)=>l.value})),
  ...modes.map(v=>v===true).map(need=>{
    const id=name+(need?".overt-right":".shared-right"),leftRequires=[is(slot(marker,"requiresOvert"),need)];
    // A consumer of an original shared operator may need to know whether
    // its immediate right daughter already has a different overt governor.
    // Ordinary lists expose no such additional live state.
    if(!need&&shareableRight)return deriveBinary({id,left:marker,right:end,out:shareableRight,fromRegion:region,
      leftRequires,assign:{licensed:fromRight("licensed")},selectedInputs:"both",realize:(_f,m,r)=>({m:m.value,r:r.value})});
    return deriveBinary({id,left:marker,right:end,out:open,fromRegion:region,
      leftRequires,rightRequires:need?[is(slot(end,"licensed"),true)]:undefined,assign:{},selectedInputs:"both",realize:(_f,m,r)=>({m:m.value,r:r.value})});
  }),
  ...(shareableRight?[deriveUnary({id:name+".selected-shared-right",input:shareableRight,out:open,assign:{},selectedInputs:"left",realize:(_f,r)=>r.value})]:[]),
  deriveBinary({id:name+".prepend",left:item,right:open,out:group,fromRegion:region,assign:{licensed:fromLeft("licensed")},
   selectedInputs:"both",realize:(_f,l,r)=>join(l.value,r.value.m,r.value.r)})
 ];
 // Some links may share an operator only from a particular original left
 // daughter. This is a valence of the actual governor, not the spelling of
 // the right term or a look back into a previously accumulated list.
 if(localLicense){
  const dependent=boundedPort<{}, {m:ControlMarker;r:T}>(name+".governor-complement",{});
  rules.push(deriveBinary({id:name+".dependent-right",left:localLicense.marker,right:end,out:dependent,fromRegion:region,
   rightRequires:[is(slot(end,"licensed"),false)],assign:{},selectedInputs:"both",realize:(_f,m,r)=>({m:m.value,r:r.value})}),
   deriveBinary({id:name+".local-governor",left:localLicense.governor,right:dependent,out:group,fromRegion:region,
    assign:{licensed:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>join(l.value,r.value.m,r.value.r)}));
 }
 // Some original operands have no autonomous license at all. Their
 // complete right suffix can be carried leftward across unmarked peers,
 // but only the actual declaring governor may close it. An intervening
 // independently marked clause cannot pass that obligation backwards.
 if(dependent){
  const owed=boundedPort<{},T>(name+".awaiting-governor",{});
  const marked=boundedPort<{}, {m:ControlMarker;r:T}>(name+".dependent-continuation",{});
  const shared=[is(slot(marker,"requiresOvert"),false)];
  rules.push(deriveUnary({id:name+".unlicensed-final-operand",input:dependent.operand,out:owed,fromRegion:region,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:name+".share-unlicensed-tail",left:marker,right:owed,out:marked,fromRegion:region,leftRequires:shared,assign:{},selectedInputs:"both",realize:(_f,m,r)=>({m:m.value,r:r.value})}),
   ...[open,marked].map((p,i)=>deriveBinary({id:name+".unlicensed-operand/"+i,left:dependent.operand,right:p,out:owed,fromRegion:region,assign:{},selectedInputs:"both",realize:(_f,l,r)=>join(l.value,r.value.m,r.value.r)})),
   deriveBinary({id:name+".carry-unfilled-governor",left:item,right:marked,out:owed,fromRegion:region,leftRequires:[is(slot(item,"licensed"),false)],assign:{},selectedInputs:"both",realize:(_f,l,r)=>join(l.value,r.value.m,r.value.r)}),
   deriveBinary({id:name+".discharge-original-governor",left:dependent.license,right:marked,out:group,fromRegion:region,assign:{licensed:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>join(l.value,r.value.m,r.value.r)}));
 }
 return {group,rules};
}
