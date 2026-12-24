import {governedOccurrenceDuration} from "./period-port";
import {sharedEventRules,sharedEventPositions} from "./relational-coordination";
import {contrastiveLead} from "../coordination/weekday-contrast";
import {indicationOperator} from "../indication";
import {measuredOnset} from "../quantity/measurement";
import {formOnset} from "../action/form-obligation";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {publishSelectedActionOccurrences} from "../../../hpsg/action-binding";
import {eventTimingNominalFacts} from "../../../event-timing-expression";
import {listConnector as separator,listConnectorRules} from "../program/list-connector";
import {overtNextMedication,punctuatedSequenceBoundary,overtWithholdingRules,overtCommandRegion} from "../coordination/overt-command";
import {civilPeriodMultiplier} from "./period-multiplier";
import {weeklyPositions,dailyPositions} from "./weekly";
import {originalDaypart,sharedMealGovernor,genericMealModifier,qualifiedDaypart} from "./events";
import {originalSiteOnset} from "../anatomy/certified-nominal";
import type {Source} from "../action/terms";
import {FhirPeriodUnit} from "../../../types";
import {physicalEnclosures} from "../coordination/enclosures";
import {visitExceptionRules,excludedVisitPositions} from "./visit-exception";
import {exceptionOperator,fencedCalendarOperands} from "./exception";
import {boundedPort,pairedSeries,deriveUnary,deriveBinary,slot,oneOf,literal,fromLeft,fromRight,finiteMeet,commonFinite} from "../../bounded";
import {agree,is,isOneOf,type Port,type RegisteredRule} from "../../kernel";
import {punctuationPort} from "../program/terminal";
import {connectivePort} from "../program/markers";
import {disjunctiveLinks} from "../program/serial-list";
import {occurrenceSource,keyParts,type CompositionMember,type CompositionProgram,type ControlMarker,type SelectedTokenSpan} from "../../domain";
import {availableTimeOn} from "./open-action";
import {actionSlots,openActionSlots,completedOrdinaryAmount,measuredMemberPort} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {publishActionMember} from "../action/member";
import {distributedPrescription,publishDistributed,type PrescriptionModifier} from "../program/shared-prescription";
import {realizeOwnedTime} from "./owned-time";
import {TimeSlot,timeSlots,type TimeValue} from "./values";
import {frontedTemporalRoles,preposedTime,openPostposedTime,postposedTime,occupiedTimeAtoms,independentTimeSlots,positionalTime,standingTime,selectedUnion,positionalDomain,positionalSorts,occupiedRoleNames,roleLayout,roleEquations,type Occupancy,type TimingAtom,type PositionCohort,type DaySelection,daySelection} from "./intersection";
type Extent={readonly start:number;readonly end:number};
interface Fringe {readonly time:TimeValue;readonly position:SelectedTokenSpan;readonly before:boolean}
type PositionKind=TimingAtom|"dated-visit"|"mixed-position";
export interface TimeList {readonly sharedArgument?:SelectedTokenSpan;readonly cycle?:{n:number;source:Source;position:SelectedTokenSpan};readonly exterior?:Fringe;readonly fringe?:Fringe;readonly sort:PositionKind;readonly head:TimeValue;readonly position:SelectedTokenSpan;readonly marker?:ControlMarker;readonly next?:TimeList}
interface Axes extends Occupancy{readonly kind:PositionKind;readonly cohort:PositionCohort;readonly daySelection:DaySelection;readonly distribute:boolean}
const flag=oneOf(false,true);
// Both source placements use the SAME positional class, original connector,
// homogeneous visit/calendar cohort agreement, and disjunction state. Only the indexed
// source extension direction differs; neither loop can start at every token.
export function registeredTimeLists(atom:Port<{readonly kind:TimingAtom},TimeValue>,weekday:Port<{readonly kind:TimingAtom;single:boolean},TimeValue>,
 calendarGovernor:Port<{readonly kind:TimingAtom},Source>,located:(t:TimeValue,s:Source,before:boolean)=>TimeValue){
 const kindDomain=oneOf(...positionalSorts,"dated-visit","mixed-position"),layout={...roleLayout,kind:kindDomain,cohort:oneOf("visit-position","weekday","date-event","dated-visit"),daySelection,distribute:flag},op=oneOf("and","or","then"),rules:RegisteredRule[]=[];
 rules.push(overtNextMedication,punctuatedSequenceBoundary,...overtWithholdingRules);
 // A complete governed anatomical complement is also a possible exterior
 // boundary. It is not assigned to the medication by the list: the head
 // must still discharge its own independent, route-compatible Site slot.
 // A separately governed, measured administration duration can also follow
 // a finished visit list. Only the medication can license that duration.
 const region=overtCommandRegion.withEnds(originalSiteOnset,formOnset,contrastiveLead,governedOccurrenceDuration,indicationOperator,measuredOnset,exceptionOperator);
 rules.push(...listConnectorRules,...sharedEventRules);
 // A genuine following meal relation can close an original daypart noun
 // list. This endpoint is not permission to close arbitrary Time or doses.
 const daypartSuffix=region.withEnds(genericMealModifier).suffix;
 const and=boundedPort<{},ControlMarker>("time.conjunctive-list-marker",{});rules.push(deriveUnary({id:"time.conjunctive-link",input:separator,out:and,requires:[is(slot(separator,"op"),"and")],assign:{},selectedInputs:"left",realize:(_f,m)=>m.value}));
 const enclosed=boundedPort<{readonly kind:TimingAtom},TimeValue>("time.paired-joint",{kind:positionalDomain});
 for(const k of positionalSorts)rules.push(pairedSeries({id:"time.paired-series/"+k,boxes:physicalEnclosures,out:enclosed,stem:atom,key:"kind",kind:k,link:and,assign:{kind:literal(k)},
  realize:parts=>{let list:TimeList|undefined,mark:ControlMarker|undefined;
    for(let i=parts.length-1;i>=0;i--){const p=parts[i];if(p.marker)mark=p.selected.value;else{list={sort:k,head:p.selected.value,position:{start:p.selected.start,end:p.selected.end},marker:mark,next:list};mark=undefined;}}
    return jointPositions(k,list!);}}));
 rules.push(...occupiedTimeAtoms(enclosed,positionalSorts,"time.paired-occupancy/"));
 const leftRoles=roleEquations(fromLeft),rightRoles=roleEquations(fromRight);
 // Two independently described visits keep their position and calendar
 // together. These are ordinary disjoint temporal operands, not a new
 // lexical clock or a cross-product of days and positions. The coordinated
 // argument itself has a single new active kind and no hidden owner.
 const operand=boundedPort<Axes,TimeValue>("time.coordinable-position",layout);
 rules.push(deriveUnary({id:"time.coordinable-simple-position",input:positionalTime,out:operand,
    assign:{...leftRoles,kind:fromLeft("kind"),cohort:fromLeft("cohort"),daySelection:fromLeft("daySelection"),distribute:fromLeft("distribute")},selectedInputs:"left",realize:(_f,p)=>p.value}),
   deriveUnary({id:"time.coordinable-dated-visit",input:standingTime,out:operand,
    requires:occupiedRoleNames.map(k=>is(slot(standingTime,k),k==="position"||k==="calendar")),
    assign:{...roleEquations(k=>literal(k==="position"||k==="calendar")),kind:literal("dated-visit"),cohort:literal("dated-visit"),daySelection:literal("unavailable"),distribute:literal(true)},selectedInputs:"left",realize:(_f,t)=>t.value}));
 // The residual support passed through the list is exactly the union of
 // already selected orthogonal slots. The ordinary disjoint relation licensed
 // these children, and each further nominal is of the same registered sort.
 const unionRoles=roleEquations(k=>finiteMeet(k,k,true,false));
 const namedWeekday=boundedPort<{},TimeValue>("calendar.original-named-position",{});
 const single=[is(slot(weekday,"single"),true)];
 rules.push(deriveUnary({id:"calendar.bare-named-position",input:weekday,out:namedWeekday,requires:single,assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
  deriveBinary({id:"calendar.located-named-position",left:calendarGovernor,right:weekday,out:namedWeekday,rightRequires:single,
   assign:{},selectedInputs:"both",realize:(_f,g,h)=>located(h.value,g.value,true)}));
 function spine(front:boolean){
   const name=front?"time.fronted-list":"time.list",scope={fromRegion:front?region.prefix:region.suffix};
   const tail=boundedPort<Axes,TimeList>(name+".operand",layout),group=boundedPort<Axes,TimeList>(name+".group",layout);
   type M={marker:ControlMarker;tail:TimeList};
   const marked=boundedPort<Axes&{op:string},M>(name+".with-marker",{...layout,op});
   rules.push(deriveUnary({id:name+"-final-position",input:operand,out:tail,...scope,
     assign:{...leftRoles,kind:fromLeft("kind"),cohort:fromLeft("cohort"),daySelection:fromLeft("daySelection"),distribute:fromLeft("distribute")},selectedInputs:"left",realize:(f,h)=>({head:h.value,sort:f.kind,position:{start:h.start,end:h.end}})}),
    deriveUnary({id:name+"-interior-tail",input:group,out:tail,...scope,
     assign:{...leftRoles,kind:fromLeft("kind"),cohort:fromLeft("cohort"),daySelection:fromLeft("daySelection"),distribute:fromLeft("distribute")},selectedInputs:"left",realize:(_f,t)=>t.value}));
   // Only selected noun classes that license bare juxtaposition enter
   // this list. Clock pairs, a missed conjunction, and two unrelated
   // dosing heads are not made conjunctive by their physical proximity.
   function adjacent<I extends object>(stem:string,sort:"weekday"|"event",original:Port<I,TimeValue>,admit:typeof scope,roles:typeof rightRoles,
    selection:"eligible"|"unavailable",where?:ReturnType<typeof is<I,boolean>>[]){
    const series=boundedPort<{plural:boolean},TimeList>(name+"."+stem+"s",{plural:flag});
    const member=(h:import("../../kernel").Selected<TimeValue>,next?:TimeList):TimeList=>({sort,head:h.value,position:{start:h.start,end:h.end},next});
    const assign={...roles,kind:literal(sort),cohort:literal(sort==="event"?"visit-position":"weekday"),daySelection:literal(selection),distribute:literal(false)};
    rules.push(deriveUnary({id:name+"-"+stem,input:original,out:series,...admit,requires:where,assign:{plural:literal(false)},selectedInputs:"left",realize:(_f,h)=>member(h)}),
     front?deriveBinary({id:name+"-adjacent-"+stem,left:series,right:original,out:series,...admit,rightRequires:where,assign:{plural:literal(true)},selectedInputs:"both",realize:(_f,t,h)=>member(h,t.value)}):
      deriveBinary({id:name+"-adjacent-"+stem,left:original,right:series,out:series,...admit,leftRequires:where,assign:{plural:literal(true)},selectedInputs:"both",realize:(_f,h,t)=>member(h,t.value)}),
     deriveUnary({id:name+"-joint-"+stem+"s",input:series,out:group,...scope,requires:[is(slot(series,"plural"),true)],assign,selectedInputs:"left",realize:(_f,t)=>t.value}));
    return {series,assign};
   }
   const {series:serial,assign:jointDayparts}=adjacent("daypart","event",originalDaypart,front?scope:{fromRegion:daypartSuffix},
    roleEquations(k=>literal(k==="position")),"eligible");
   rules.push(deriveBinary({id:name+"-qualified-daypart-nominal",left:serial,right:genericMealModifier,out:group,...scope,
    leftRequires:[is(slot(serial,"plural"),true)],assign:jointDayparts,
    selectedInputs:"both",realize:(_f,n,m)=>{
     const pos=jointPositions("event",front?inOrder(n.value):n.value,undefined,t=>qualifiedDaypart(t,m.value,false,true));
     const head={...pos,range:{start:pos.range.start,end:m.value.time.range.end}};
     return {sort:"event",head,position:{start:n.start,end:m.end}};
    }}));
   // The same named weekday can continue a list whose other members are
   // explicitly coordinated. Only an original singleton name may supply the
   // implicit seam. A whole interval, independent prescription, unrelated
   // fitting clock or range cannot be promoted to a missing list connector.
   const week=boundedPort<{distribute:boolean},TimeList>(name+".named-weekdays",{distribute:flag});
   const weekGroup={...roleEquations(k=>literal(k==="calendar")),kind:literal("weekday"),cohort:literal("weekday"),daySelection:literal("unavailable")};
   const unit=(h:import("../../kernel").Selected<TimeValue>,t?:TimeList):TimeList=>{
    if(!t)return {sort:"weekday",head:h.value,position:{start:h.start,end:h.end}};
    const a=front?t.head.range.end:h.value.range.end,b=front?h.value.range.start:t.head.range.start;
    return {sort:"weekday",head:h.value,position:{start:h.start,end:h.end},next:t,marker:{kind:"and",implicit:true,listDelimiter:true,sourceRange:{start:a,end:b},key:[h.value,t.head]}};
   };
   rules.push(deriveUnary({id:name+"-named-weekday",input:namedWeekday,out:week,...scope,assign:{distribute:literal(false)},selectedInputs:"left",realize:(_f,h)=>unit(h)}),
    deriveUnary({id:name+"-original-weekday-group",input:group,out:week,...scope,
     requires:[is(slot(group,"kind"),"weekday"),...occupiedRoleNames.filter(k=>k!=="calendar").map(k=>is(slot(group,k),false))],
     assign:{distribute:fromLeft("distribute")},selectedInputs:"left",realize:(_f,g)=>g.value}),
    front?deriveBinary({id:name+"-adjacent-named-weekday",left:week,right:namedWeekday,out:group,...scope,
      assign:{...weekGroup,distribute:fromLeft("distribute")},selectedInputs:"both",realize:(_f,g,h)=>unit(h,g.value)}):
     deriveBinary({id:name+"-adjacent-named-weekday",left:namedWeekday,right:week,out:group,...scope,
      assign:{...weekGroup,distribute:fromRight("distribute")},selectedInputs:"both",realize:(_f,h,g)=>unit(h,g.value)}));
   // A fronted civil selector may govern the entire subsequent list only
   // while all original positions still admit that same civil unit.
   if(front)for(const kind of ["weekday","event"] as const)rules.push(deriveBinary({id:kind==="weekday"?"calendar.fronted-week-list-head":"time.fronted-day-list-head",left:civilPeriodMultiplier,right:positionalTime,out:tail,...scope,
     rightRequires:[is(slot(positionalTime,"kind"),kind),is(slot(positionalTime,"cadence"),false),...(kind==="event"?[is(slot(positionalTime,"daySelection"),"eligible")]:[])],
     assign:{...rightRoles,cadence:kind==="event"?fromLeft("nonunitStride"):literal(true),kind:fromRight("kind"),cohort:fromRight("cohort"),daySelection:literal(kind==="event"?"governed":"unavailable"),distribute:literal(false)},selectedInputs:"both",
     realize:(_f,n,t)=>({head:t.value,position:{start:t.start,end:t.end},sort:kind,cycle:{...n.value,position:{start:n.start,end:n.end}}})}));
   // The terminal nominal need not itself touch the outside clause boundary.
   // Its true neighbor may complete that boundary using the ordinary installed
   // slot intersection. Carry the entire neighbor as one deferred adjunct;
   // an incompatible position cannot enter this continuation at all.
   type PositionedValue=Pick<import("../../kernel").Selected<TimeValue>,"start"|"end"|"value">;
   const scopedSeed=(f:Axes,h:PositionedValue,s:PositionedValue):TimeList=>
      ({head:h.value,sort:f.kind,position:{start:h.start,end:h.end},fringe:{time:s.value,position:{start:s.start,end:s.end},before:front}});
   rules.push(front?deriveBinary({id:name+"-shared-adjunct",left:frontedTemporalRoles,right:operand,out:tail,...scope,compatibleOperandsOf:independentTimeSlots,
     assign:{...unionRoles,kind:fromRight("kind"),cohort:fromRight("cohort"),daySelection:fromRight("daySelection"),distribute:fromRight("distribute")},selectedInputs:"both",realize:(f,s,h)=>scopedSeed(f,h,s)}):
    deriveBinary({id:name+"-shared-adjunct",left:operand,right:standingTime,out:tail,...scope,compatibleOperandsOf:independentTimeSlots,
     assign:{...unionRoles,kind:fromLeft("kind"),cohort:fromLeft("cohort"),daySelection:fromLeft("daySelection"),distribute:fromLeft("distribute")},selectedInputs:"both",realize:(f,h,s)=>scopedSeed(f,h,s)}));
   // A conjunctive series is also one filled position/calendar operand.
   // Its last source position is known from the same registered boundary.
   // Accept it with an orthogonal actual position, never reinterpret its OR
   // branches as mandatory visits or replace an already occupied role.
   const boundJoint=(s:import("../../kernel").Selected<TimeList>,forward:boolean):PositionedValue=>{
    const list=forward?inOrder(s.value):s.value;
    return {start:s.start,end:s.end,value:withNeighbors(jointPositions(list.sort,list),list)};
   };
   const jointOnly=[is(slot(group,"distribute"),false),isOneOf(slot(group,"kind"),...positionalSorts,"mixed-position")];
   rules.push(front?deriveBinary({id:name+"-compatible-joint",left:group,right:positionalTime,out:tail,...scope,
    leftRequires:jointOnly,compatibleOperandsOf:independentTimeSlots,
    assign:{...unionRoles,kind:fromRight("kind"),cohort:fromRight("cohort"),daySelection:fromRight("daySelection"),distribute:fromRight("distribute")},selectedInputs:"both",
    realize:(f,g,h)=>scopedSeed(f,h,boundJoint(g,true))}):
   deriveBinary({id:name+"-compatible-joint",left:positionalTime,right:group,out:tail,...scope,
    rightRequires:jointOnly,compatibleOperandsOf:independentTimeSlots,
    assign:{...unionRoles,kind:fromLeft("kind"),cohort:fromLeft("cohort"),daySelection:fromLeft("daySelection"),distribute:fromLeft("distribute")},selectedInputs:"both",
    realize:(f,h,g)=>scopedSeed(f,h,boundJoint(g,false))}));
   const markerAssign={...(front?leftRoles:rightRoles),op:(front?fromRight:fromLeft)("op"),kind:(front?fromLeft:fromRight)("kind"),cohort:(front?fromLeft:fromRight)("cohort"),daySelection:(front?fromLeft:fromRight)("daySelection"),distribute:(front?fromLeft:fromRight)("distribute")};
   rules.push(front?deriveBinary({id:name+"-edge",left:tail,right:separator,out:marked,...scope,assign:markerAssign,
    selectedInputs:"both",realize:(_f,t,m)=>({marker:m.value,tail:t.value})}):
    deriveBinary({id:name+"-edge",left:separator,right:tail,out:marked,...scope,assign:markerAssign,selectedInputs:"both",realize:(_f,m,t)=>({marker:m.value,tail:t.value})}));
   const cons=(f:Axes,h:import("../../kernel").Selected<TimeValue>,m:M):TimeList=>({head:h.value,position:{start:h.start,end:h.end},sort:f.kind,cycle:m.tail.cycle,fringe:m.tail.fringe,marker:m.marker,next:m.tail});
   for(const op of ["and","or"] as const){const requires=[is(slot(marked,"op"),op)],assign={...(front?leftRoles:rightRoles),kind:commonFinite("kind","kind","mixed-position",...positionalSorts,"dated-visit"),cohort:(front?fromLeft:fromRight)("cohort"),cadence:finiteMeet("cadence","cadence",true,false),
     daySelection:finiteMeet("daySelection","daySelection","unavailable","governed","eligible"),distribute:op==="or"?literal(true):finiteMeet("distribute","distribute",true,false)};
     rules.push(front?deriveBinary({id:name+"/"+op,left:marked,right:operand,out:group,...scope,
       unify:[agree(slot(marked,"cohort"),slot(operand,"cohort"))],excludes:{left:{daySelection:"governed"},right:{daySelection:"unavailable"}},leftRequires:requires,assign,selectedInputs:"both",realize:(f,m,h)=>cons(f,h,m.value)}):
       deriveBinary({id:name+"/"+op,left:operand,right:marked,out:group,...scope,
       unify:[agree(slot(operand,"cohort"),slot(marked,"cohort"))],rightRequires:requires,assign,selectedInputs:"both",realize:(f,h,m)=>cons(f,h,m.value)}));}
   if(!front)return group;
   const ordered=boundedPort<Axes,TimeList>("time.fronted-ordered-positions",layout),offered=boundedPort<Axes,TimeList>("time.fronted-group",layout),
    assign={...leftRoles,kind:fromLeft("kind"),cohort:fromLeft("cohort"),daySelection:fromLeft("daySelection"),distribute:fromLeft("distribute")};
   // Both placements receive the same completed Time list. A physical
   // introductory comma belongs after the whole selected group, not a visit.
   rules.push(deriveUnary({id:name+"-ordered",input:group,out:ordered,...scope,assign,selectedInputs:"left",realize:(_f,t)=>inOrder(t.value)}),
    deriveUnary({id:name+"-coordinate-governors",input:sharedEventPositions,out:ordered,...scope,
     assign:{...roleEquations(k=>literal(k==="position")),kind:literal("event"),cohort:literal("visit-position"),daySelection:literal("eligible"),distribute:literal(true)},selectedInputs:"left",realize:(_f,t)=>t.value}),
    deriveUnary({id:name+"-bare",input:ordered,out:offered,...scope,assign,selectedInputs:"left",realize:(_f,t)=>t.value}),
    deriveBinary({id:name+"-delimited",left:ordered,right:punctuationPort,out:offered,...scope,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],
     assign,selectedInputs:"left",realize:(_f,t)=>t.value}));
   return offered;
 }
 const extended=boundedPort<{distribute:boolean},TimeList>("time.closed-list-with-adjunct",{distribute:flag});
 function completed(front:boolean,source:ReturnType<typeof spine>){
   const name=front?"time.fronted-list":"time.list",scope={fromRegion:front?region.prefix:region.suffix};
   // Once the list-internal source is closed, the ordinary exterior slot
   // relation observes only occupied roles, not which physical spelling
   // produced them. Keep internal sort and witnesses deferred on the group.
   const sealed=boundedPort<Occupancy&{distribute:boolean},TimeList>(name+".adjunct-recipient",{...roleLayout,distribute:flag});
   const out=boundedPort<Occupancy&{distribute:boolean},TimeList>(name+".local-term",{...roleLayout,distribute:flag});
   // Selection of the actual following nominal is itself a constituent
   // boundary, even when another genuine adjunct follows the entire group.
   if(!front)rules.push(deriveUnary({id:"time.nominal-closes-related-positions",input:sharedEventPositions,out:sealed,
    assign:{...roleEquations(k=>literal(k==="position")),distribute:literal(true)},selectedInputs:"left",
    realize:(_f,g)=>g.value}));
   const merge=(g:import("../../kernel").Selected<TimeList>,s:import("../../kernel").Selected<TimeValue>):TimeList=>
      ({...g.value,exterior:{time:s.value,position:{start:s.start,end:s.end},before:!front}});
   rules.push(deriveUnary({id:name+"-seal",input:source,out:sealed,...scope,assign:{...leftRoles,distribute:fromLeft("distribute")},selectedInputs:"left",realize:(_f,g)=>g.value}),
    deriveUnary({id:name+"-local",input:sealed,out,...scope,assign:{...leftRoles,distribute:fromLeft("distribute")},selectedInputs:"left",realize:(_f,g)=>g.value}),
    front?deriveBinary({id:name+"-outer-adjunct",left:sealed,right:standingTime,out,...scope,compatibleOperandsOf:independentTimeSlots,
       assign:{...unionRoles,immediate:literal(false),distribute:fromLeft("distribute")},selectedInputs:"both",realize:(_f,g,s)=>merge(g,s)}):
    deriveBinary({id:name+"-outer-adjunct",left:frontedTemporalRoles,right:sealed,out,...scope,compatibleOperandsOf:independentTimeSlots,
       assign:{...unionRoles,immediate:literal(false),distribute:fromRight("distribute")},selectedInputs:"both",realize:(_f,s,g)=>merge(g,s)}));
   // A complete list can end at one physical boundary, while an independently
   // licensed following Time absorbs that punctuation (e.g. a local maximum).
   // Do not require the combined span to fit the *former* list region. The
   // left constituent is already region-closed; only disjoint original slots
   // on its immediately adjacent right can now participate.
   if(!front)rules.push(deriveBinary({id:"time.closed-series-following-adjunct",left:sealed,right:standingTime,out:extended,compatibleOperandsOf:independentTimeSlots,
    assign:{distribute:fromLeft("distribute")},selectedInputs:"both",realize:(_f,g,s)=>({...g.value,exterior:{time:s.value,position:{start:s.start,end:s.end},before:false}})}));
   // A selected week domain distributes over the original closed day
   // group, never over an independent prescription or a group of clocks.
   if(!front)for(const kind of ["weekday","event"] as const)rules.push(deriveBinary({id:kind==="weekday"?"calendar.period-of-named-week-group":"time.period-of-named-day-group",left:civilPeriodMultiplier,right:source,out,...scope,
     rightRequires:[is(slot(source,"kind"),kind),is(slot(source,"cadence"),false),...(kind==="event"?[is(slot(source,"daySelection"),"eligible")]:[])],assign:{...rightRoles,immediate:literal(false),cadence:kind==="event"?fromLeft("nonunitStride"):literal(true),distribute:fromRight("distribute")},selectedInputs:"both",
     realize:(_f,n,g)=>({...g.value,cycle:{...n.value,position:{start:n.start,end:n.end}}})}));
   return out;
 }
 rules.push(...visitExceptionRules);
 const originalAfter=spine(false),after=completed(false,originalAfter),before=completed(true,spine(true));
 for(const kind of ["weekday","date-event"] as const){
   const noForeign=occupiedRoleNames.filter(k=>k!=="calendar").map(k=>is(slot(originalAfter,k),false));
   rules.push(deriveUnary({id:"calendar.restrictable-series/"+kind,input:originalAfter,out:fencedCalendarOperands,fromRegion:region.suffix,
    requires:[is(slot(originalAfter,"kind"),kind),is(slot(originalAfter,"distribute"),false),...noForeign],assign:{kind:literal(kind)},selectedInputs:"left",realize:(_f,t)=>jointPositions(kind,t.value)}));
 }
 // A signed dose-slot selection consumes this same conjunctive list, not
 // independent prescriptions or a disjunction of interchangeable targets.
 rules.push(deriveUnary({id:"time.addressable-joint-visits",input:originalAfter,out:excludedVisitPositions,fromRegion:region.suffix,
  requires:[is(slot(originalAfter,"cohort"),"visit-position"),is(slot(originalAfter,"distribute"),false),
   ...occupiedRoleNames.filter(k=>k!=="position").map(k=>is(slot(originalAfter,k),false))],
  assign:{},selectedInputs:"left",realize:(_f,h)=>jointPositions(h.value.sort,h.value)}));
 const activeOwner=boundedPort<{before:boolean;after:boolean},CompositionMember>("time.alternative-recipient",{before:flag,after:flag});
 rules.push(deriveUnary({id:"time.choice-open-medication",input:actionSlots,out:activeOwner,requires:[...availableTimeOn(actionSlots),...completedOrdinaryAmount],
   assign:{before:literal(true),after:literal(true)},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value)}),
   deriveUnary({id:"time.choice-external-medication",input:measuredMemberPort,out:activeOwner,requires:[isOneOf(slot(measuredMemberPort,"timeAuthority"),"external-member","postposed-action","nominal-choice")],
   assign:{before:fromLeft("before"),after:fromLeft("after")},selectedInputs:"left",realize:(_f,a)=>a.value}));
 // A closed list fills a temporal valence of one *open* medication.
 // Carry only its occupied roles; later Amount, Site, Route and Indication
 // remain ordinary valence selections on that same original predicate.
 for(const [front,source] of [[false,after],[true,before]] as const){
  const consume=[is(slot(openActionSlots,"use"),"medication"),...availableTimeOn(openActionSlots)],
   plural=[is(slot(source,"distribute"),true)],owner=front?fromRight:fromLeft,roles=front?fromLeft:fromRight;
  const assign={...forwardSlots(owner),...roleEquations(roles),selectedTime:literal(true),sharedPositions:literal(true),temporalFringe:literal(true),singularImmediate:literal(false)};
  const bind=(a:import("../../kernel").Selected<import("../action/terms").ClinicalAction>,t:import("../../kernel").Selected<TimeList>)=>
   ({...a.value,sharedPositions:{list:t.value,span:{start:t.start,end:t.end}}});
  rules.push(front?deriveBinary({id:"time.fronted-shared-valence",left:source,right:openActionSlots,out:openActionSlots,leftRequires:plural,rightRequires:consume,assign,
   selectedInputs:"both",realize:(_f,t,a)=>bind(a,t)}):deriveBinary({id:"time.postposed-shared-valence",left:openActionSlots,right:source,out:openActionSlots,leftRequires:consume,rightRequires:plural,assign,
   selectedInputs:"both",realize:(_f,a,t)=>bind(a,t)}));
 }
 rules.push(deriveUnary({id:"time.publish-shared-valences",input:openActionSlots,out:distributedPrescription,
  requires:[is(slot(openActionSlots,"sharedPositions"),true),is(slot(openActionSlots,"use"),"medication"),is(slot(openActionSlots,"selectedAmount"),true),is(slot(openActionSlots,"basis"),"ordinary")],
  assign:{},selectedInputs:"left",realize:(_f,h)=>{
   const a=h.value,t=a.sharedPositions!,m=publishActionMember({...a,standingTime:undefined}),common:SelectedTokenSpan[]=[];
   if(h.start<t.span.start)common.push({start:h.start,end:t.span.start});
   if(t.span.end<h.end)common.push({start:t.span.end,end:h.end});
   return {realize:r=>distributedPositions({...m,tokenSpans:common},{start:h.start,end:h.end},t.list,r,a.standingTime)};
  }}));
 // A noun whose own region is closed can transfer its precise occupied
 // roles to the open Action. Subsequent Time now meets that Action directly:
 // never build the full product of list masks and exterior Time masks here.
 const joint=(_f:unknown,t:import("../../kernel").Selected<TimeList>)=>withNeighbors(jointPositions(t.value.sort,t.value),t.value);
 rules.push(deriveUnary({id:"time.joint-postposition",input:after,out:openPostposedTime,fromRegion:region.suffix,requires:[is(slot(after,"distribute"),false)],assign:{...leftRoles,immediate:literal(false),sourceClosed:literal(true),singularImmediate:literal(false)},selectedInputs:"left",realize:joint}),
  deriveUnary({id:"time.joint-preposition",input:before,out:preposedTime,fromRegion:region.prefix,requires:[is(slot(before,"distribute"),false)],assign:{...leftRoles,immediate:literal(false),singularImmediate:literal(false)},selectedInputs:"left",realize:joint}),
  deriveUnary({id:"time.completed-exterior-joint",input:extended,out:postposedTime,requires:[is(slot(extended,"distribute"),false)],assign:{singularImmediate:literal(false)},selectedInputs:"left",realize:joint}));
 // A disjunction or a coordinated list of whole dated visits distributes
 // the shared owner. Its earlier temporal mask is no longer live here.
 // The original connectors alone distinguish alternatives from conjunction.
 function distributed(g:typeof after,id:string){
  const out=boundedPort<{},TimeList>(id,{});
  rules.push(deriveUnary({id:id+"/close",input:g,out,requires:[is(slot(g,"distribute"),true)],assign:{},selectedInputs:"left",realize:(_f,x)=>x.value}));
  return out;
 }
 const rightMembers=distributed(after,"time.postposed-choices"),leftMembers=distributed(before,"time.preposed-choices");
 rules.push(deriveUnary({id:"time.completed-exterior-choice",input:extended,out:rightMembers,requires:[is(slot(extended,"distribute"),true)],assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}));
 rules.push(deriveBinary({id:"time.select-alternatives",left:activeOwner,right:rightMembers,out:distributedPrescription,
    leftRequires:[is(slot(activeOwner,"after"),true)],assign:{},selectedInputs:"both",realize:(_f,a,t)=>({realize:r=>distributedPositions(a.value,{start:a.start,end:a.end},t.value,r)})}),
   deriveBinary({id:"time.fronted-alternatives",left:leftMembers,right:activeOwner,out:distributedPrescription,
    rightRequires:[is(slot(activeOwner,"before"),true)],assign:{},selectedInputs:"both",realize:(_f,t,a)=>({realize:r=>distributedPositions(a.value,{start:a.start,end:a.end},t.value,r)})}),
  ...publishDistributed);
 return rules;
}
// The prefix grew from the opposite boundary. Reverse its chosen persistent
// spine once; no growing member arrays or historical references in admission.
function inOrder(reversed:TimeList):TimeList{let previous:TimeList|undefined,marker:ControlMarker|undefined;
 for(let n:TimeList|undefined=reversed;n;n=n.next){previous={sharedArgument:n.sharedArgument,sort:reversed.sort,head:n.head,position:n.position,fringe:n.fringe,cycle:reversed.cycle,marker,next:previous};marker=n.marker;}
 return previous!;
}
function withNeighbors(t:TimeValue,l:TimeList){return withFringe(withFringe(l.cycle?(l.sort==="weekday"?weeklyPositions:dailyPositions)(l.cycle,t):t,l.fringe),l.exterior);}
function withFringe(t:TimeValue,adjunct:Fringe|undefined){return !adjunct?t:adjunct.before?selectedUnion(adjunct.time,t):selectedUnion(t,adjunct.time);}
function displacement(s:TimeValue["schedule"]){return s.offset??s.offsetMin??s.offsetMax;}
function sameDisplacement(a:TimeValue["schedule"],b:TimeValue["schedule"]):boolean{
 return a.offset===b.offset && a.offsetMin===b.offsetMin && a.offsetMax===b.offsetMax;
}
export function jointPositions(kind:PositionKind,list:TimeList,end?:TimeList,position=sharedMealGovernor()):TimeValue{
 const first=list.head,last={start:first.range.start,end:first.range.end},origins:TimeValue["origins"][number][]=[],daughters:NonNullable<TimeValue["daughters"]>[number][]=[],ranges:Extent[]=[];
 const times=new Set<string>(),days=new Set<NonNullable<TimeValue["schedule"]["dayOfWeek"]>[number]>(),events=new Set<NonNullable<TimeValue["schedule"]["when"]>[number]>();
 let reference:TimeValue["schedule"]|undefined,commonOffset=true,hasLink=false,hasConjunct=false,daily=false,defaultCadence:TimeValue["defaultCadence"];const dates:NonNullable<TimeValue["schedule"]["calendarEvents"]>[number][]=[];
 for(let n:TimeList|undefined=list;n&&n!==end;n=n.next){
   const t=kind==="event"||kind==="mixed-position"?position(n.head):n.head;
   const v=t.schedule;if(!reference)reference=v;else commonOffset&&=sameDisplacement(reference,v);
   last.end=t.range.end;for(const origin of t.origins)origins.push(origin);
   const coordinatedClock=kind==="clock"&&n.position&&timeSlots(t.schedule)===TimeSlot.Clock&&!t.schedule.unresolvedClock&&t.schedule.timeOfDay?.length===1?
      {...n.position,clock:t.schedule.timeOfDay[0]}:undefined;
   for(const d of t.daughters??[])daughters.push(coordinatedClock?{...d,coordinatedClock}:d);for(const r of t.schedule.sourceRanges??[t.range])ranges.push(r);
   if(n.next&&n.next!==end){hasLink=true;if(!n.marker?.listDelimiter||n.marker.implicit)hasConjunct=true;}
   if(n.marker&&n.next!==end)origins.push(n.marker);
   if(kind==="mixed-position")for(const x of t.schedule.timeOfDay??[])times.add(x);
   if(kind==="clock")for(const x of t.schedule.timeOfDay!)times.add(x);
   else if(kind==="weekday")for(const x of t.schedule.dayOfWeek!)days.add(x);
   else if(kind==="date-event")for(const d of t.schedule.calendarEvents!)dates.push(d);
   else {for(const x of t.schedule.when??[])events.add(x);
     // This is an original unit-day *position*, not a synthetic frequency
     // inferred from how many named clocks happen to occur.
     if(t.schedule.period===1&&t.schedule.periodUnit==="d")daily=true;
     defaultCadence??=t.defaultCadence;
   }
 }
 const schedule={...(reference&&commonOffset&&displacement(reference)!==undefined?{offset:reference.offset,offsetMin:reference.offsetMin,offsetMax:reference.offsetMax}:{}),...(daily?{period:1,periodUnit:FhirPeriodUnit.Day}:{}),...(kind==="mixed-position"?{...(times.size?{timeOfDay:[...times]}:{}),...(events.size?{when:[...events]}:{})}:kind==="clock"?{timeOfDay:[...times]}:kind==="weekday"?{dayOfWeek:[...days]}:kind==="date-event"?{calendarEvents:dates}:{when:[...events]}),sourceRanges:ranges};
 return {jointVisitCount:kind==="mixed-position"&&hasConjunct?times.size+events.size:undefined,serialOpportunities:hasLink&&!hasConjunct||undefined,defaultCadence,slots:first.slots|(daily?TimeSlot.Cadence:0),range:last,origins,daughters,schedule};
}

/** The selected owner remains the same positive administration on every
 * permitted branch. AND within a branch retains jointly due Events; an OR
 * starts a new clinical alternative, never a second concurrent dose. */
function distributedPositions(member:CompositionMember,recipient:SelectedTokenSpan,list:TimeList,modifier?:PrescriptionModifier,commonTime?:TimeValue):CompositionProgram {
 const members:CompositionMember[]=[],links:CompositionProgram["links"][number][]=[];
 const kind=list.sort;
 // Resolve each selected noun exactly once before counting displacements. A
 // borrowed preposition and its selected measure end at the same noun boundary.
 if(kind==="event"||kind==="mixed-position"){const position=sharedMealGovernor(),nodes:TimeList[]=[];
  for(let n:TimeList|undefined=list;n;n=n.next)nodes.push({...n,head:position(n.head)});
  for(let i=nodes.length-1;i>=0;i--)nodes[i]={...nodes[i],next:nodes[i+1]};list=nodes[0];
 }
 const position=(t:TimeValue)=>t;
 let split:ControlMarker|undefined,start=list,groupId:string|undefined,matched=false,branchId=1;
 const withOwnerTime=(t:TimeValue)=>{
   const timed=withNeighbors(t,list);
   return commonTime?(commonTime.range.start<timed.range.start?selectedUnion(commonTime,timed):selectedUnion(timed,commonTime)):timed;
 };
 function append(last:TimeList,end?:TimeList,allocated?:boolean,retainOriginals=false,allowance?:CompositionMember["allowance"],unresolved=false){
   const t=start.next===end?(kind==="event"||kind==="mixed-position"?position(start.head):start.head):jointPositions(kind,start,end,position);
   let owned=withOwnerTime(t);
   // The count covers this selected AND arm, not each occurrence copied
   // from it. Here each event is a positively required, distinct appointment.
   if(allocated)owned={...owned,schedule:{...owned.schedule,frequency:(t.schedule.when?.length??0)+(t.schedule.timeOfDay?.length??0),timingCode:undefined}};
   if(allowance)owned={...owned,schedule:{...owned.schedule,count:undefined,countMax:undefined}};
   let m=realizeOwnedTime(member,owned,occurrenceSource(member.administration!),"administration");
   if(retainOriginals&&m.selectedAction?.frame===m.administration?.owner&&m.selectedAction?.head){
    const prior=m.selectedAction.frame,args=[];
    for(const d of t.daughters??[])if(d.value.when?.length===1&&d.argument.relation){
     args.push({...d.argument,normalized:eventTimingNominalFacts(d.value.when[0]).nominalEvent,authoredPhrase:true as const});
    }
    if(args.length){const frame=preserveSelectedActionOrigin(prior,{...prior,args:[...prior.args,...args],span:m.sourceRange,
      sourceText:m.selectedAction.head.source.input.slice(m.sourceRange.start,m.sourceRange.end)});
     const synsem=publishSelectedActionOccurrences(m.synsem,m.synsem.head.method,m.synsem.valence.instructionActions?.map(f=>f===prior?frame:f));
     m={...m,synsem,selectedAction:{...m.selectedAction,frame},administration:{owner:frame,quantity:synsem.head.dose??m.administration!.quantity}};
    }
   }
   if(unresolved)m={...m,synsem:{...m.synsem,valence:{...m.synsem.valence,unresolvedAdministrationScope:"adjacent"}}};
   const choice=groupId?{groupId,branchId:"branch-"+branchId,...(member.choice?{nested:member.choice}:{})}:member.choice;
   if(split)links.push({from:members.length-1,to:members.length,kind:cuts.has(split)?"alternative":"coordination",sourceRange:split.sourceRange});
   // The shared recipient and the selected continuous AND arm are original
   // daughters. Other OR arms lie inside the text envelope but have no claim here.
   const common=member.tokenSpans??[recipient],arm={start:start.position.start,end:last.position.end};
   const spans=[...common];let at=0;while(at<spans.length&&spans[at].start<arm.start)at++;spans.splice(at,0,arm);
   for(const fringe of [list.fringe,list.exterior,list.cycle])if(fringe){let j=0;while(j<spans.length&&spans[j].start<fringe.position.start)j++;spans.splice(j,0,fringe.position);}
   if(list.sharedArgument){let j=0;while(j<spans.length&&spans[j].start<list.sharedArgument.start)j++;spans.splice(j,0,list.sharedArgument);}
   const branch={...m,...(allowance?{allowance}:{}),choice,tokenSpans:spans};
   const restricted=modifier?.apply(branch,m.synsem.head.schedule);
   if(restricted)matched=true;
   members.push(restricted??branch);
 }
 function* originalMarkers(){for(let n:TimeList|undefined=list;n;n=n.next)if(n.marker)yield n.marker;}
 const cuts=disjunctiveLinks(originalMarkers());for(const m of cuts)if(m.kind==="or"){groupId="time-choice-"+m.sourceRange.start+"-"+m.sourceRange.end;break;}
 function emitArm(a:TimeList,z:TimeList,end?:TimeList){
   let distinctOffsets=false,appointments=0;const tranche:TimeList[]=[];
   for(let n:TimeList|undefined=a;n&&n!==end;n=n.next){
    appointments++;if(n.next&&n.next!==end&&(kind==="dated-visit"||!sameDisplacement(n.head.schedule,n.next.head.schedule))){
     if(!sameDisplacement(n.head.schedule,n.next.head.schedule))distinctOffsets=true;tranche.push(n);
    }
   }
   let allocated=false,allowance:CompositionMember["allowance"];
   if(tranche.length){
    // Each branch is the same originally measured administration, even
    // when its visits require separate rows only to preserve day/clock tuples.
    // A total visit allowance covers that original holder, not each row.
    const whole=withOwnerTime(jointPositions(kind,a,end,position)),r=whole.schedule;
    allowance={groupId:"source-visit-"+recipient.start+"-"+recipient.end+"-"+a.position.start,count:r.count,countMax:r.countMax,sameAdministration:true};
    if(distinctOffsets&&kind!=="dated-visit"&&r.frequency!==undefined&&!whole.implicitCivilVisits){
      // Do not split a single shared budget into multiple row-level budgets.
      // A fully enumerated daily count partitions once; an incompatible
      // count retains one original schedule for review.
      if(r.frequency!==appointments||r.period!==1||r.periodUnit!=="d"||r.frequencyMax!==undefined||r.periodMax!==undefined){append(z,end,false,true,undefined,r.period!==1||r.periodUnit!=="d"||r.frequencyMax!==undefined||r.periodMax!==undefined);return;}
      allocated=true;
    }
   }
   for(const n of tranche){append(n,n.next,allocated,false,allowance);split=n.marker;start=n.next!;}
   append(z,end,allocated,false,allowance);
 }
 let arm=list;
 for(let n:TimeList|undefined=list;n;n=n.next){
   if(!n.next||n.marker&&cuts.has(n.marker)){emitArm(arm,n,n.next);if(n.next){split=n.marker;arm=start=n.next;branchId++;}}
 }
 // No selected temporal branch can host the requested weekday. Retain the
 // common owner’s signed wording in each possible view without activation.
 if(modifier&&!matched)for(let i=0;i<members.length;i++)members[i]=modifier.unmatched(members[i]);
 return {key:[...keyParts(member.key),list],members,links};
}
