import {ROUTE_TERMS} from "../../../locales/route-terms";
import {resolveMedicationInstructionAction} from "../../../instruction-action-terminology";
import type {FhirCoding,RouteCode} from "../../../types";
import {codingSystemWithSnomedDefault} from "../../../snomed";
/** Both the administration method and the compartment are explicitly
 * registered. A vein as a landmark neither makes a drug injectable nor
 * makes a superficial placement intravenous. */
const compartments=new Map<string,RouteCode>(),methods=new Map<string,Set<string>>();
for(const locale of Object.keys(ROUTE_TERMS) as (keyof typeof ROUTE_TERMS)[]){
 const terms=ROUTE_TERMS[locale];
 for(const route of Object.keys(terms) as RouteCode[]){
  const r=terms[route];if(!r?.injectionCompartment)continue;
  const m=resolveMedicationInstructionAction(r.verb)?.administrationMethod,system=m&&codingSystemWithSnomedDefault(m);if(!m?.code||!system)continue;
  compartments.set(r.injectionCompartment,route);
  let codes=methods.get(system);if(!codes)methods.set(system,codes=new Set());codes.add(m.code);
 }
}
export const compartmentRoutes=Array.from(new Set(compartments.values()));
export function compartmentMethod(m?:FhirCoding){const system=m&&codingSystemWithSnomedDefault(m);return !!m?.code&&!!system&&!!methods.get(system)?.has(m.code);}
export function compartmentRoute(coding?:FhirCoding){return coding?.code&&codingSystemWithSnomedDefault(coding)==="http://snomed.info/sct"?compartments.get(coding.code):undefined;}
