import {boundedPort,declaredLexical,lexRead,lexicalVocabulary,tokenText,deriveBinary,fromRight,literal,slot} from "../../bounded";
import {agree,is,isOneOf} from "../../kernel";
import {bareInstructionActionVocabulary,configuredInstructionActionSurfaces,normalizeActionSurface} from "../../../instruction-action-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {ROUTE_TEXT} from "../../../maps";
import type {Token} from "../../../parser-state";
import type {MedicationInstructionActionDefinition as Definition,ParseOptions,RouteCode} from "../../../types";
import {openActionSlots,registeredRoute,mannerClass} from "./certified-ports";
import {forwardSlots} from "./slot-projection";
import {bindRoute} from "./route";
import type {Source} from "./terms";

/** A dedicated route construction must unify with this original Method.
 * Ordinary route names belong to the generic Route vocabulary, never here. */
export function methodRouteSense(d:Definition){for(const l in d.realizerConfig?.locales)if(d.realizerConfig?.locales?.[l]?.routePhrases)return d.code;return "";}
export function methodRouteEntries(options?:ParseOptions){
 const genericHeads=new Map<string,Definition>();const defined=new Map<string,Definition>();
 for(const {surface,definition} of bareInstructionActionVocabulary(options)){genericHeads.set(surface,definition);if(methodRouteSense(definition))defined.set(definition.code,definition);}
 const shadowed=new Set(options?.instructionActionMap?configuredInstructionActionSurfaces(options.instructionActionMap):[]);
 const dependentHeads:{surface:string;definition:Definition}[]=[],routes:{words:string[];route:RouteCode;sense:string}[]=[];
 const seenHead=new Set<string>(),seenRoute=new Set<string>();for(const [sense,d] of defined)for(const locale in d.realizerConfig?.locales){
  const cfg=d.realizerConfig?.locales?.[locale];if(!cfg?.routePhrases)continue;
  for(const code in cfg.routePhrases){const route=code as RouteCode,surface=cfg.routePhrases[code],key=normalizeActionSurface(surface);
   if(!ROUTE_TEXT[route]||options?.routeMap?.[key]&&options.routeMap[key]!==route)continue;
   const words=lexVocabulary(surface,options).map(t=>t.lower),id=JSON.stringify([sense,route,...words]);if(words.length&&!seenRoute.has(id)){seenRoute.add(id);routes.push({words,route,sense});}
  }
  const authored=cfg.finiteUnmodalLabel??d.i18n?.[locale];if(!authored)continue;
  const k=normalizeActionSurface(authored),prior=genericHeads.get(k),id=sense+"\0"+k;
  // A homographic generic positive administration can express the more
  // specific Method ONLY with its own overt registered route construction.
  if(prior&&prior.code!==sense&&prior.definesDose&&prior.administrationMethod&&!shadowed.has(k)&&!seenHead.has(id)){seenHead.add(id);dependentHeads.push({surface:authored,definition:d});}
 }
 return {dependentHeads,routes};
}
export function methodRoutes(entries:ReturnType<typeof methodRouteEntries>){
 const v=lexicalVocabulary(entries.routes,r=>r.words,tokenText<Token>("lower"));
 const p=boundedPort<{route:RouteCode;sense:string},{code:RouteCode;text:string;sourceRange:Source["range"]}>("route.method-specific",{route:registeredRoute,sense:mannerClass},
  declaredLexical<typeof v,{route:RouteCode;sense:string},Source,{code:RouteCode;text:string;sourceRange:Source["range"]}>(v,{route:lexRead("row","route"),sense:lexRead("row","sense")},{realize:({match,source})=>({code:match.row.route,text:ROUTE_TEXT[match.row.route],sourceRange:source.range})},{source:"occurrence"}));
 const leftRequires=[is(slot(openActionSlots,"method"),true),is(slot(openActionSlots,"explicitRoute"),false),isOneOf(slot(openActionSlots,"use"),"medication","route-dependent")],u=agree(slot(openActionSlots,"methodRouteSense"),slot(p,"sense"));
 const regs=([false,true] as const).map(bound=>deriveBinary({id:"action.method-specific-route/"+(bound?"agree":"fill"),left:openActionSlots,right:p,out:openActionSlots,leftRequires:bound?leftRequires:[...leftRequires,is(slot(openActionSlots,"route"),null)],
  unify:bound?[u,agree(slot(openActionSlots,"route"),slot(p,"route"))]:[u],assign:{...forwardSlots(),use:literal("medication"),route:fromRight("route"),explicitRoute:literal(true)},selectedInputs:"both",
  realize:(_f,a,r)=>bindRoute(a.value,r.value)}));
 return {ports:[p],rules:regs};
}
