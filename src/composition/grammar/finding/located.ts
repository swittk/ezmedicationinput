import type {Finding} from "./index";
import type {LocalNominal} from "../action/terms";
import {composeLocalizedRecords} from "../../../localization";
import {selectedSiteLabels} from "../../../selected-argument-wording";
import {getBodySiteText} from "../../../body-site-lookup";
import {getAdviceRelationRealizations} from "../../../relation-terminology";
import {joinLocalizedTokens} from "../../../locale-realization";
import {buildSnomedFindingSiteCoding} from "../../../snomed-postcoordination";

/** An original locative selects the finding's site, not a medication's
 * destination. The input may contain both; neither owner transfers its Site.
 * A site-qualified observation is distinct from its unqualified parent. */
export function locatedFinding(n:Finding,local:LocalNominal):Finding{
 const site=local.site!,range={start:n.range.start,end:local.source.range.end},text=n.input.slice(range.start,range.end);
 const relation=local.argument.relation!,siteLabels=selectedSiteLabels(site)??local.argument.i18n;
 const code=site.coding,english=code?.code&&getBodySiteText({...code,code:code.code});
 const nominal=english?{en:english,...siteLabels}:siteLabels;
 const labels=composeLocalizedRecords([n.argument.i18n,getAdviceRelationRealizations(relation),nominal],(words,l)=>joinLocalizedTokens(l,words));
 const siteKey=site.lookupRequest?.canonical??local.argument.normalized??local.argument.text;
 const component=local.argument.coding??site.coding;
 const coding=buildSnomedFindingSiteCoding({focusCoding:n.argument.coding,siteCoding:component,display:text,spatialRelation:site.spatialRelation});
 const argument={...n.argument,text,span:range,normalized:labels?.en??text,i18n:labels,...(coding?{coding}:{}),
   components:[...(n.argument.components??[{role:"head" as const,text:n.argument.text,coding:n.argument.coding}]),{role:"qualifier" as const,text:local.source.text,coding:component}]};
 // Only the original code pair can give a postcoordinated coding. A
 // local vocabulary with no such combination retains its distinct
 // source components and cannot silently evaluate a bare patient state.
 const owner=n.state&&(n.qualified?n.state.name:n.observationKey??n.state.name)+":"+relation+":"+(component?.code?[component.system??"",component.code].join("|"):siteKey);
 return {...n,argument,range,normalized:labels?.en?.toLowerCase()??text.toLowerCase(),qualified:true,last:local.source.last,
   location:{headCanonical:n.lemma??n.normalized,locativeSiteCanonical:siteKey,locativeSiteCoding:component,locativeSiteSpatialRelation:site.spatialRelation},
   state:n.state&&{...n.state,name:owner!,text,wording:argument,...(coding?.system&&coding.code?{finding:{...coding,system:coding.system,code:coding.code}}:{})}};
}
