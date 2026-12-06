import type { CanonicalAdministrationTechnique, FhirCodeableConcept } from "./types";

/** Pure terminology projection of an already selected clinical technique. */
export function serializeAdministrationTechnique(
  kind: CanonicalAdministrationTechnique | undefined
): { route?: FhirCodeableConcept; method?: FhirCodeableConcept } | undefined {
  if (!kind) return undefined;
  if (kind === "occlusive-dressing") return {
    route: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration",
      code: "OCDRESTA", display: "Occlusive dressing technique" }] },
    method: { coding: [
      { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C38286", display: "Occlusive Dressing Technique" },
      { system: "http://snomed.info/sct", code: "447056002", display: "Occlusive dressing technique" }
    ] }
  };
  const spit = kind === "swish-spit";
  return { route: { text: spit ? "swish and spit, oromucosal" : "Swish and swallow, oromucosal", coding: [
    { system: "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration",
      code: spit ? "SWISHSPIT" : "SWISHSWAL",
      display: spit ? "Swish and spit out, oromucosal" : "Swish and swallow, oromucosal" },
    { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: spit ? "C38302" : "C38303",
      display: spit ? "Swish and Spit Route of Administration" : "Swish and Swallow Route of Administration" }
  ] } };
}
