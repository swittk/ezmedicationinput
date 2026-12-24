import type {Grammar,Port,RegisteredRule} from "../../src/composition/kernel";
import {supportLicenses} from "../../src/composition/kernel/disjoint-support";
import {pairedRelations,boxedUnions} from "../../src/composition/kernel/paired-rule";

/** This authoring test proves a relation's incoming incidence. Retain every
 * original producer of a relevant port, including region and support inputs;
 * downstream consumers can't add a reading to a daughter. No inferred issuer,
 * local replacement grammar or copied rule (certificate identity is physical). */
export function inputClosure(grammar:Grammar,targets:readonly RegisteredRule[]):Grammar {
 const byOutput=new Map<Port<any>,RegisteredRule[]>(),selected=new Set<RegisteredRule>(),seen=new Set<Port<any>>();
 for(const r of grammar.phraseRules){const rs=byOutput.get(r.out);if(rs)rs.push(r);else byOutput.set(r.out,[r]);}
 function visit(p:Port<any>){if(seen.has(p))return;seen.add(p);for(const r of byOutput.get(p)??[])include(r);}
 function include(r:RegisteredRule){if(selected.has(r))return;selected.add(r);
  if(r.kind==="binary"){visit(r.left);visit(r.right);}else{visit(r.input);if(r.kind==="observe")visit(r.evidence);}
  if(r.fromBoundary)visit(r.fromBoundary);for(const p of r.scopes??[])visit(p);
  const geom=r.fromRegion?.region;if(geom)for(const p of [geom.boundary,...geom.enclosures,...geom.starts,...geom.startsAfter,...geom.ends])visit(p);
  const paired=pairedRelations.get(r),box=paired?.boxes??boxedUnions.get(r);
  if(box){visit(box.opening);visit(box.closing);}if(paired){visit(paired.stem);visit(paired.link);visit(paired.reverse);}
  const license=supportLicenses.get(r) as RegisteredRule|undefined;if(license){include(license);visit(license.out);}
 }
 for(const r of targets){include(r);visit(r.out);}
 return {lexicalPorts:grammar.lexicalPorts,phraseRules:grammar.phraseRules.filter(r=>selected.has(r))};
}
