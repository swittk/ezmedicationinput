import {boundedPort,deriveBinary,fromLeft,fromRight,literal,finiteMeet} from "../../bounded";
import type {Port,RegisteredRule,Unary} from "../../kernel";
import type {Domain} from "../../shape";
import {openPostposedTime,preposedTime,frontedTemporalRoles,standingTime,roleLayout,roleEquations,independentTimeSlots,selectedUnion,type Occupancy} from "./intersection";
import type {TimeValue} from "./values";

type Fields<I extends object>={readonly [K in keyof Required<I>]:ReturnType<typeof fromLeft>};
type Layout<I extends object>={readonly [K in keyof Required<I>]:Domain};
/** Fronted Time belongs to one still-open owner. A second Time on its far
 * side must occupy disjoint roles under the original Time intersection.
 * Neither the owner type nor its polarity changes that equation. */
export function frontedOwnerTime<I extends object,A>(d:{
 port:Port<I,A>; layout:Layout<I>; eligible:Unary<I,I,A,A>["requires"];
 source:(side:typeof fromLeft)=>Fields<I>;filled:(side:typeof fromLeft,immediate:ReturnType<typeof literal>,roles:(key:keyof Occupancy)=>ReturnType<typeof literal>)=>Fields<I>;
 joined:(owner:A,time:TimeValue)=>A;
 ids:readonly [fringe:string,fronted:string,left:string,both:string];
}):readonly RegisteredRule[]{
 const [fringe,fronted,left,both]=d.ids;
 const held=boundedPort<I&Occupancy,{owner:A;time:TimeValue}>(fringe,{...d.layout,...roleLayout} as Layout<I&Occupancy>);
 return [
  deriveBinary({id:fronted,left:preposedTime,right:d.port,out:d.port,rightRequires:d.eligible,
    assign:d.filled(fromRight,fromLeft("singularImmediate"),fromLeft),selectedInputs:"both",realize:(_f,t,a)=>d.joined(a.value,t.value)}),
  deriveBinary({id:left,left:frontedTemporalRoles,right:d.port,out:held,rightRequires:d.eligible,
    assign:{...d.source(fromRight),...roleEquations(fromLeft)} as Fields<I&Occupancy>,selectedInputs:"both",
    realize:(_f,t,a)=>({owner:a.value,time:t.value})}),
  deriveBinary({id:both,left:held,right:standingTime,out:d.port,compatibleOperandsOf:independentTimeSlots,
    assign:d.filled(fromLeft,literal(false),k=>k==="immediate"?literal(false):finiteMeet(k,k,true,false)),selectedInputs:"both",realize:(_f,l,r)=>d.joined(l.value.owner,selectedUnion(l.value.time,r.value))})];
}

/** After an independently governed complement, the displaced local Time can
 * be refined only by genuinely disjoint roles of this same selected owner. */
export function refineExposedTime<I extends object,A>(d:{
 id:string;port:Port<I,A>;eligible:Unary<I,I,A,A>["requires"];filled:(roles:Fields<Occupancy>)=>Fields<I>;
 original:(owner:A)=>TimeValue|undefined;joined:(owner:A,time:TimeValue)=>A;
}){return deriveBinary({id:d.id,left:d.port,right:openPostposedTime,out:d.port,leftRequires:d.eligible,
 compatibleOperandsOf:independentTimeSlots,assign:d.filled(roleEquations(k=>k==="immediate"?literal(false):finiteMeet(k,k,true,false))),
 selectedInputs:"both",realize:(_f,a,t)=>{const prior=d.original(a.value);return d.joined(a.value,prior?selectedUnion(prior,t.value):t.value);}});}
