import type {LeadFacet} from "./condition";
import type {Port} from "../../kernel";
import {is} from "../../kernel";
import {boundedPort,deriveBinary,deriveUnary,slot} from "../../bounded";
import type {OriginalResidual} from "../../domain";
import {positiveMeasuredTerm,provisionalPrescription} from "../program/completion";
import {clinicalSourceRegion} from "../program/source-region";
import {punctuationPort} from "../program/terminal";
import {refineTerminalMember} from "../program/sequence";
/** The syntax of an originally marked patient state can close without an
 * assessable finding. Retain only its adjacent, independently measured
 * consequent for review. A dangling operator, a naked unknown noun, or a
 * sentence boundary cannot supply a treatment or assert a finding. */
export function frontedUnassessedGuard(guard:Port<{finite:boolean;relation:LeadFacet["relation"]},OriginalResidual>){
 const local=boundedPort<{},OriginalResidual>("directive-scope.finite-unassessed-local",{});
 const prefix=clinicalSourceRegion.prefix,finite=[is(slot(guard,"finite"),true)],single=[is(slot(positiveMeasuredTerm,"plural"),false)];
 return [
  deriveUnary({id:"directive-scope.fronted-unassessed-wording",input:guard,out:local,fromRegion:prefix,requires:finite,assign:{},selectedInputs:"left",realize:(_f,g)=>g.value}),
  deriveBinary({id:"directive-scope.delimited-unassessed-wording",left:guard,right:punctuationPort,out:local,fromRegion:prefix,leftRequires:finite,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{},selectedInputs:"both",realize:(_f,g,c)=>({...g.value,tokens:{start:g.start,end:c.end}})}),
  deriveBinary({id:"directive-scope.provisional-consequent",left:local,right:positiveMeasuredTerm,out:provisionalPrescription,fromRegion:clinicalSourceRegion.through,rightRequires:single,assign:{},selectedInputs:"both",realize:(_f,g,p)=>refineTerminalMember(p.value,m=>({...m,residual:g.value}))}),
  // That same complete but unevaluable clause can follow its recipient.
  // The following independent clinical sentence must not lose its own dose
  // merely because normalization uses a semicolon instead of a period.
  deriveBinary({id:"directive-scope.provisional-postposed-condition",left:positiveMeasuredTerm,right:guard,out:provisionalPrescription,fromRegion:clinicalSourceRegion.through,leftRequires:single,rightRequires:finite,assign:{},selectedInputs:"both",realize:(_f,p,g)=>refineTerminalMember(p.value,m=>({...m,residual:g.value}))})
 ];
}
