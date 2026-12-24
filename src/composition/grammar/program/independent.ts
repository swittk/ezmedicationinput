import {equalStructuredValues} from "../../../stable-structure";
import {deriveUnary,deriveBinary,literal,slot} from "../../bounded";
import {isOneOf,type Port,type Unary} from "../../kernel";
import type {CompositionProgram} from "../../domain";
import type {Token} from "../../../parser-state";
import {punctuationPort,independentDelimiter} from "./terminal";
import {appendAtPhase,lastProgramMember} from "./sequence";

type Equations<O>={readonly [K in keyof Required<O>]:ReturnType<typeof literal>};
type Paused={previous:CompositionProgram;marker:Token};
/** Independent authored blocks share a single punctuation edge and its
 * semantic operation. A producer declares only which local facts may be
 * carried across the block and which outstanding obligations license exit. */
export function independentBlocks<L extends object,B extends object,P extends object>(
 id:string,term:Port<L,CompositionProgram>,body:Port<B,CompositionProgram>,paused:Port<P,Paused>,
 out:Port<{},CompositionProgram>,enter:Equations<B>,pause:Equations<P>,resume:Equations<B>,
 mayFinish?:Unary<B,{},CompositionProgram,CompositionProgram>["requires"]){
 return [
  deriveUnary({id:id+".start",input:term,out:body,atStart:true,assign:enter,selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:id+".boundary",left:body,right:independentDelimiter,out:paused,assign:pause,selectedInputs:"both",realize:(_f,p,m)=>({previous:p.value,marker:m.value})}),
  deriveBinary({id:id+".independent",left:paused,right:term,out:body,assign:resume,selectedInputs:"both",realize:(_f,p,g)=>{
    const {previous,marker}=p.value,term=g.value,prior=lastProgramMember(previous),entry=term.members[0];
    // An explicitly fronted prospective course on the original measured
    // successor controls this one hard boundary. A bare period, a closing
    // "for the next few days", or an instruction never supplies this link.
    const extent=entry?.administration&&prior?.administration&&entry.synsem.valence.temporal?.durations?.find(d=>d.followsCourse);
    const exit=prior?.synsem.cont.clinicalAdjunct?.courseEnd,next=entry?.synsem.cont.clinicalAdjunct?.courseStart;
    const common=exit&&next&&(exit.anchor==="treatment-start"||exit.anchor==="treatment-day-start")&&equalStructuredValues(exit,next);
    const link=extent?{kind:"sequence" as const,phaseBoundary:true as const,sourceRange:extent.sourceRange}
     :common?{kind:"sequence" as const,phaseBoundary:true as const,sourceRange:{start:marker.sourceStart,end:marker.sourceEnd}}
     :{kind:"independent" as const,implicit:true as const,sourceRange:{start:marker.sourceStart,end:marker.sourceEnd}};
    return appendAtPhase(previous,term,link,[marker],true);}}),
  deriveUnary({id:id+".complete",input:body,out,requires:mayFinish,assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
  // A trailing comma can finish the writing of an already complete program.
  // It never closes a Time/IF operand or acts as an independent interior seam.
  deriveBinary({id:id+".final-punctuation",left:body,right:punctuationPort,out,atEnd:true,leftRequires:mayFinish,rightRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","comma")],assign:{},selectedInputs:"left",realize:(_f,p)=>p.value})
 ];
}
