import {boundedPort,deriveUnary,literal,oneOf,slot} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {reasonOperand} from "./observation-ports";
import {connectivePort} from "../program/markers";
import {governedSuffix,type OvertLicense,type SuffixOperator} from "../coordination/governed-suffix";
import type {Indication} from "./meaning";
import type {ControlMarker} from "../../domain";
const item=boundedPort<OvertLicense,Indication>("indication.reason-operand",{licensed:oneOf(false,true)});
const marker=boundedPort<SuffixOperator,ControlMarker>("indication.reason-connective",{requiresOvert:oneOf(false)});
const literalOperand=boundedPort<{},Indication>("indication.ungoverned-literal",{});
const explicitNominal=boundedPort<{},Indication>("indication.original-need-with-reason",{});
const spine=governedSuffix("indication.reason-series",item,marker,(l,m,r)=>({...l,range:{start:l.range.start,end:r.range.end},
 join:m.kind==="and"?"and" as const:"or" as const,next:r}),undefined,undefined,undefined,{operand:literalOperand,license:explicitNominal});
/** Only a physically marked PRN/onset licenses the first reason. Further actual
 * findings may inherit or reintroduce a distinct onset under the shared
 * coordination relation. Source-terminal groups cannot shift in front of
 * another medication before their authored right boundary. */
export function coordinatedReasons(marked:Port<{},Indication>,out:Port<{before:boolean},Indication>,governed:Port<{explicit:boolean},Indication>){return [
 deriveUnary({id:"indication.marked-operand",input:marked,out:item,assign:{licensed:literal(true)},selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveUnary({id:"indication.bare-operand",input:reasonOperand,out:item,requires:[is(slot(reasonOperand,"literal"),false)],assign:{licensed:literal(false)},selectedInputs:"left",
  realize:(_f,x)=>({range:x.value.range,finding:x.value,inherited:true as const})}),
 deriveUnary({id:"indication.explicit-nominal-owner",input:governed,out:explicitNominal,requires:[is(slot(governed,"explicit"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"indication.text-only-continuation",input:reasonOperand,out:literalOperand,requires:[is(slot(reasonOperand,"literal"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>({range:n.value.range,finding:n.value,inherited:true as const})}),
 deriveUnary({id:"indication.coordinating-operator",input:connectivePort,out:marker,requires:[isOneOf(slot(connectivePort,"kind"),"and","or")],
  assign:{requiresOvert:literal(false)},selectedInputs:"left",realize:(_f,c)=>c.value}),
 ...spine.rules,
 deriveUnary({id:"indication.governed-coordination",input:spine.group,out,requires:[is(slot(spine.group,"licensed"),true)],assign:{before:literal(false)},
  selectedInputs:"left",realize:(_f,g)=>g.value})
];}
