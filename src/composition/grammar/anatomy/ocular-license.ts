import {boundedPort,deriveBinary,slot} from "../../bounded";
import {is,type KeyPart} from "../../kernel";
import {actionLayout,actionSlots,type ActionSlots} from "../action/certified-ports";
import type {ClinicalAction} from "../action/terms";
/** An ocular abbreviation or a systemic-unit measure alone is legitimate. If
 * both are selected by one actual medication they need independent explicit
 * route evidence. Until the source supplies it, there is no completed Action,
 * dose, Site, or implicit route that another family can take as a fact. */
export const opaqueOcularConflict={left:{ocularPermit:false,explicitRoute:false},right:{ocularPermit:false}} as const;
export const requiresOcularRoute=boundedPort<ActionSlots,ClinicalAction>("action.awaiting-route-corroboration",actionLayout);
export function selectOcularCompatible<T extends {ocularPermit:boolean},R>(
 d:Parameters<typeof deriveBinary<ActionSlots,T,ActionSlots,ClinicalAction,R,ClinicalAction>>[0]){
 const noRoute=opaqueOcularConflict;
 return [deriveBinary({...d,excludes:noRoute as typeof d.excludes}),
   deriveBinary({...d,id:d.id+"/await-route",out:requiresOcularRoute,
    leftRequires:[...d.leftRequires??[],is(slot(actionSlots,"explicitRoute"),noRoute.left.explicitRoute),is(slot(actionSlots,"ocularPermit"),noRoute.left.ocularPermit)],
    rightRequires:[...d.rightRequires??[],is<T,KeyPart>(slot(d.right,"ocularPermit"),noRoute.right.ocularPermit)]})];
}
