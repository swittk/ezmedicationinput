import {boundedPort,deriveUnary,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {CompositionMember} from "../../domain";
import {actionSlots} from "./certified-ports";
import {offerUnmeasuredTreatment} from "../procedure/certified-sequence";
import {publishMember} from "../program/completion";
import {publishActionMember} from "./member";
/** The clinician selected a positive medication Method and its own anatomical
 * target, but no quantitative dose. Preserve this real prescription for
 * preview without turning it into either nondosing care or an executable unit. */
export const unmeasuredTreatment=boundedPort<{},CompositionMember>("action.unmeasured-treatment",{});
export const originalMedicationSite=[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"method"),true),
 is(slot(actionSlots,"selectedSite"),true),isOneOf(slot(actionSlots,"siteSlot"),"med-site","locative","compartment")];
export const undosedTreatmentRules=[
 deriveUnary({id:"action.prescribed-location-without-amount",input:actionSlots,out:unmeasuredTreatment,
  requires:[...originalMedicationSite,is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"guard"),"none")],
  assign:{},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value,"unmeasured-medication")}),
 deriveUnary({id:"action.prescribed-method-manner-without-amount",input:actionSlots,out:unmeasuredTreatment,
  requires:[is(slot(actionSlots,"selectedManner"),true),is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"method"),true),is(slot(actionSlots,"selectedAmount"),false)],
  assign:{},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value,"unmeasured-medication")}),
 deriveUnary({id:"action.named-medication-without-amount",input:actionSlots,out:unmeasuredTreatment,
  requires:[is(slot(actionSlots,"use"),"medication"),isOneOf(slot(actionSlots,"medicationTheme"),"stated","liquid"),is(slot(actionSlots,"selectedAmount"),false)],
  assign:{},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value,"unmeasured-medication")}),offerUnmeasuredTreatment(unmeasuredTreatment),publishMember(unmeasuredTreatment)
];
