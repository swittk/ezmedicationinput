import {
  BodySiteCode,
  BodySiteSpatialRelation,
  FhirCodeableConcept,
  FhirR6CodeableConcept,
  FhirR6Coding,
  FhirR6Extension,
  FhirCoding,
  FhirExtension
} from "./types";
import { cloneStructuredValue } from "./stable-structure";
import { mergeTranslationPrimitiveElement } from "./fhir-translations";
import { quantityAnnotationExtensions } from "./fhir-quantity-operator";

import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "./snomed";

export const BODY_SITE_SPATIAL_RELATION_EXTENSION_URL =
  "urn:ezmedicationinput:body-site-spatial-relation";

const RELATION_URL = "relation";
const RELATION_TEXT_URL = "relationText";
const TARGET_URL = "target";
const TARGET_TEXT_URL = "targetText";
const SOURCE_TEXT_URL = "sourceText";

/** Copy additional authored fields without recursively detaching opaque
 * metadata. Standard FHIR annotations retain their existing clone contract. */
function copyAdditionalCodingField(target: FhirR6Coding, source: FhirR6Coding, key: string): void {
  const fields = target as Record<string, unknown>;
  const value = (source as Record<string, unknown>)[key];
  switch (key) {
    case "extension":
    case "_system":
    case "_version":
    case "_code":
    case "_display":
    case "_userSelected":
    case "i18n":
      fields[key] = cloneStructuredValue(value);
      break;
    case "__proto__":
      Object.defineProperty(fields, key, { value, enumerable: true, configurable: true, writable: true });
      break;
    default:
      fields[key] = value;
  }
}

/** Shared immutable-by-contract Coding fields for ordinary projection and
 * import. Only the explicitly named clone API detaches nested metadata. */
function sharedCodingFields(
  coding: Pick<FhirCoding, "code" | "system" | "display" | "i18n"> | undefined
): FhirCoding | undefined {
  // Output values are immutable by caller contract. Keep existing coding
  // identity (including source annotations) rather than allocating a second
  // coding shell solely to protect a caller from mutating its result.
  return coding;
}

function bodySiteCodingToFhir(coding: BodySiteCode | undefined): FhirCoding | undefined {
  if (!coding?.code) {
    return undefined;
  }
  const source: FhirCoding = coding;
  const defaultSystem = source.system === undefined && source._system === undefined;
  if (!coding.i18n) return defaultSystem ? { ...coding, system: SNOMED_SYSTEM } : coding;
  const { i18n, ...wire } = source;
  if (defaultSystem) wire.system = SNOMED_SYSTEM;
  wire._display = mergeTranslationPrimitiveElement(wire._display, i18n);
  return wire;
}

/** Top-level and nested sites share the existing anatomical Coding preference. */
export function selectPreferredSiteCoding<TCoding extends FhirR6Coding>(
  site: { coding?: TCoding[] } | undefined
): TCoding | undefined {
  let first: TCoding | undefined, defaultedSnomed: TCoding | undefined;
  for (const coding of site?.coding ?? []) {
    if (!coding.code) continue;
    if (coding.system === SNOMED_SYSTEM) return coding;
    if (codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM) defaultedSnomed ??= coding;
    first ??= coding;
  }
  return defaultedSnomed ?? first;
}

function sameSpatialCoding(left: FhirCoding | undefined, right: FhirCoding | undefined): boolean {
  if (!left?.code || !right?.code) return left?.code === right?.code;
  const system = codingSystemWithSnomedDefault(left);
  return system !== undefined && left.code === right.code &&
    system === codingSystemWithSnomedDefault(right) && left.version === right.version;
}

function spatialTargetLabel(relation: BodySiteSpatialRelation): string | undefined {
  return relation.targetConcept?.text ?? relation.targetCoding?.display ??
    relation.targetConcept?.coding?.find(coding => coding.display)?.display;
}

/** Exact typed relation equality shared by unification and realization.
 * Coding display/translation annotations do not change the relation; authored
 * relation, target and source text still have to agree completely. Rendering
 * may supply its neutral target resolver to prove equivalent retained labels. */
export function sameBodySiteSpatialRelation(
  left: BodySiteSpatialRelation | undefined, right: BodySiteSpatialRelation | undefined,
  resolveTarget?: (relation: BodySiteSpatialRelation) => string | undefined
): boolean {
  if (!left || !right) return left === right;
  return left.relationText === right.relationText &&
    sameSpatialCoding(left.relationCoding, right.relationCoding) &&
    (left.targetText ?? "") === (right.targetText ?? "") &&
    sameSpatialCoding(left.targetCoding, right.targetCoding) &&
    (left.sourceText ?? "") === (right.sourceText ?? "") &&
    (left.targetConcept?.text !== undefined && left.targetConcept.text === right.targetConcept?.text ||
      Boolean(left.targetCoding?.code) && left.targetConcept?.text === undefined &&
        right.targetConcept?.text === undefined ||
      (resolveTarget !== undefined
        ? resolveTarget(left) === resolveTarget(right)
        : spatialTargetLabel(left) === spatialTargetLabel(right)));
}

export function cloneBodySiteSpatialRelation(
  relation: BodySiteSpatialRelation | undefined
): BodySiteSpatialRelation | undefined {
  if (!relation) {
    return undefined;
  }
  const coding = relation.relationCoding;
  const target = relation.targetCoding;
  // Allocate the ordinary relation and Coding shells together. Additional
  // supplied Coding fields are copied into that shell in the same traversal;
  // only standard child annotations need detachment.
  const cloned: BodySiteSpatialRelation = {
    relationText: relation.relationText,
    relationCoding: coding
      ? { system: coding.system, code: coding.code, display: coding.display }
      : undefined,
    targetText: relation.targetText,
    targetCoding: target ? { ...target } : undefined,
    sourceText: relation.sourceText
  };
  if (target && cloned.targetCoding) {
    for (const key in target) {
      if (key !== "system" && key !== "code" && key !== "display")
        copyAdditionalCodingField(cloned.targetCoding, target, key);
    }
  }
  if (cloned.relationCoding) {
    for (const key in coding) {
      if (key !== "system" && key !== "code" && key !== "display") {
        copyAdditionalCodingField(cloned.relationCoding, coding!, key);
      }
    }
  }
  if (relation.targetConcept) {
    const concept = relation.targetConcept;
    const targetConcept = { ...concept };
    if (concept.coding) {
      targetConcept.coding = [];
      for (const source of concept.coding) {
        const current = { ...source };
        for (const key in source)
          if (key !== "system" && key !== "code" && key !== "display")
            copyAdditionalCodingField(current, source, key);
        targetConcept.coding.push(current);
      }
    }
    if (concept.extension) targetConcept.extension = cloneStructuredValue(concept.extension);
    if (concept._text) targetConcept._text = cloneStructuredValue(concept._text);
    cloned.targetConcept = targetConcept;
  }
  if (relation.retainedExtension)
    cloned.retainedExtension = cloneStructuredValue(relation.retainedExtension);
  if (relation.relationSource) {
    cloned.relationSource = { ...relation.relationSource };
    if (relation.relationSource.valueCoding) cloned.relationSource.valueCoding = cloned.relationCoding;
    if (relation.relationSource.extension)
      cloned.relationSource.extension = cloneStructuredValue(relation.relationSource.extension);
  }
  if (relation.targetSource) {
    cloned.targetSource = { ...relation.targetSource };
    if (relation.targetSource.valueCodeableConcept) cloned.targetSource.valueCodeableConcept = cloned.targetConcept;
    if (relation.targetSource.extension)
      cloned.targetSource.extension = cloneStructuredValue(relation.targetSource.extension);
  }
  for (const field of ["relationTextSource", "targetTextSource", "sourceTextSource"] as const) {
    const source = relation[field];
    if (!source) continue;
    const current = { ...source };
    if (source.extension) current.extension = cloneStructuredValue(source.extension);
    if (source._valueString) current._valueString = cloneStructuredValue(source._valueString);
    cloned[field] = current;
  }
  return cloned;
}

/** A value extension annotates its datatype, never a sibling child extension. */
function spatialValueExtension(
  source: FhirR6Extension | undefined, url: string,
  key: "valueCoding" | "valueCodeableConcept", value: FhirR6Coding | FhirR6CodeableConcept
): FhirR6Extension {
  const { extension, ...metadata } = source ?? {};
  const annotated = extension?.length
    ? { ...value, extension: [...(value.extension ?? []), ...extension] } : value;
  return { ...metadata, url, [key]: annotated };
}

export function bodySiteSpatialRelationForWire(
  relation: BodySiteSpatialRelation | undefined,
  target: "r5" | "r6"
): FhirR6Extension | undefined {
  if (!relation) {
    return undefined;
  }
  const children: FhirR6Extension[] = [];
  const relationCoding = sharedCodingFields(relation.relationCoding);
  if (relationCoding) {
    children.push(spatialValueExtension(relation.relationSource, RELATION_URL, "valueCoding", relationCoding));
  } else if (relation.relationSource) children.push(relation.relationSource);
  if (relation.relationTextSource) children.push(relation.relationTextSource);
  else if (relation.relationText) {
    children.push({ url: RELATION_TEXT_URL, valueString: relation.relationText });
  }
  if (relation.targetConcept) {
    children.push(spatialValueExtension(relation.targetSource, TARGET_URL, "valueCodeableConcept", relation.targetConcept));
    if (!relation.targetTextSource && relation.targetText !== undefined && relation.targetConcept.text !== relation.targetText)
      children.push({ url: TARGET_TEXT_URL, valueString: relation.targetText });
  } else if (relation.targetSource) {
    // Preserve the uninterpreted first target before any retained duplicate;
    // separate targetText must not synthesize a preceding concept target.
    children.push(relation.targetSource);
    if (!relation.targetTextSource && relation.targetText !== undefined)
      children.push({ url: TARGET_TEXT_URL, valueString: relation.targetText });
  } else {
    const targetCoding = bodySiteCodingToFhir(relation.targetCoding);
    if (relation.targetText || targetCoding?.code) {
      const target: FhirCodeableConcept = {};
      if (relation.targetText && !relation.targetTextSource) target.text = relation.targetText;
      if (targetCoding?.code) target.coding = [targetCoding];
      if (target.text !== undefined || target.coding) children.push({ url: TARGET_URL, valueCodeableConcept: target });
    }
  }
  if (relation.targetTextSource) children.push(relation.targetTextSource);
  if (relation.sourceTextSource) children.push(relation.sourceTextSource);
  else if (relation.sourceText) {
    children.push({ url: SOURCE_TEXT_URL, valueString: relation.sourceText });
  }
  if (relation.retainedExtension?.extension) children.push(...relation.retainedExtension.extension);
  if (!children.length) {
    return undefined;
  }
  return {
    ...relation.retainedExtension,
    url: BODY_SITE_SPATIAL_RELATION_EXTENSION_URL,
    extension: quantityAnnotationExtensions(children, target)
  };
}

export function buildBodySiteSpatialRelationExtension(
  relation: BodySiteSpatialRelation | undefined
): FhirExtension | undefined {
  return bodySiteSpatialRelationForWire(relation, "r5") as FhirExtension | undefined;
}

export function buildBodySiteSpatialRelationExtensions(
  relation: BodySiteSpatialRelation | undefined
): FhirExtension[] | undefined {
  const extension = buildBodySiteSpatialRelationExtension(relation);
  return extension ? [extension] : undefined;
}

export function parseBodySiteSpatialRelationExtension(
  concept: FhirR6CodeableConcept | undefined
): BodySiteSpatialRelation | undefined {
  const extension = concept?.extension?.find(
    (candidate) => candidate.url === BODY_SITE_SPATIAL_RELATION_EXTENSION_URL
  );
  if (!extension?.extension?.length) {
    return undefined;
  }
  // Decode each field once. The first occurrence owns its field even if
  // that occurrence's value is absent, matching the original import contract.
  let relationNode:FhirR6Extension|undefined,relationTextNode:FhirR6Extension|undefined,
    targetNode:FhirR6Extension|undefined,targetTextNode:FhirR6Extension|undefined,
    sourceNode:FhirR6Extension|undefined;
  let retainedChildren: FhirR6Extension[] | undefined;
  for (const node of extension.extension) {
    // The first recognized child owns meaning. Unknown children and any
    // additional supplied occurrence remain literal source data.
    switch (node.url) {
      case RELATION_URL: if (!relationNode) { relationNode = node; continue; } break;
      case RELATION_TEXT_URL: if (!relationTextNode) { relationTextNode = node; continue; } break;
      case TARGET_URL: if (!targetNode) { targetNode = node; continue; } break;
      case TARGET_TEXT_URL: if (!targetTextNode) { targetTextNode = node; continue; } break;
      case SOURCE_TEXT_URL: if (!sourceNode) { sourceNode = node; continue; } break;
    }
    (retainedChildren ??= []).push(node);
  }
  const retainedExtension = extension.id !== undefined || retainedChildren
    ? { ...extension, extension: retainedChildren } : undefined;
  const relationCoding=sharedCodingFields(relationNode?.valueCoding);
  const relationText=relationTextNode?.valueString??relationCoding?.display??"";
  const targetConcept=targetNode?.valueCodeableConcept;
  const targetCoding=selectPreferredSiteCoding(targetConcept);
  const targetText = targetTextNode?.valueString ?? targetConcept?.text;
  const sourceText=sourceNode?.valueString;
  const textSources: Pick<BodySiteSpatialRelation,
    "relationTextSource" | "targetTextSource" | "sourceTextSource"> = {};
  for (const [field, node] of [
    ["relationTextSource", relationTextNode], ["targetTextSource", targetTextNode],
    ["sourceTextSource", sourceNode]
  ] as const) {
    if (!node) continue;
    if (field === "targetTextSource") {
      textSources[field] = node;
      continue;
    }
    for (const key in node) if (key !== "url" && key !== "valueString") {
      textSources[field] = node;
      break;
    }
  }
  let relationSource: FhirR6Extension | undefined;
  if (relationNode) for (const key in relationNode) {
    if (key !== "url" && key !== "valueCoding") { relationSource = relationNode; break; }
  }
  let targetSource: FhirR6Extension | undefined;
  if (targetNode) for (const key in targetNode) {
    if (key !== "url" && key !== "valueCodeableConcept") {
      targetSource = targetNode;
      break;
    }
  }
  const retainedTarget = targetConcept && (targetSource || textSources.targetTextSource || (targetConcept.coding?.length ?? 0) > 1 ||
    !targetCoding && targetConcept.coding?.length ||
    targetCoding && targetCoding.system === undefined && targetCoding._system === undefined ||
    Object.keys(targetConcept).some(key => key !== "coding" && key !== "text")) ? targetConcept : undefined;
  if (!relationText && !relationCoding && !targetText && !targetCoding?.code && !sourceText && !retainedTarget &&
      !relationSource && !targetSource && !textSources.relationTextSource &&
      !textSources.targetTextSource && !textSources.sourceTextSource && !retainedExtension) {
    return undefined;
  }
  return {
    relationText,
    relationCoding,
    targetText,
    targetCoding: targetCoding?.code
      ? { ...targetCoding, code: targetCoding.code }
      : undefined,
    ...(relationSource ? { relationSource } : {}),
    ...(retainedTarget ? { targetConcept: retainedTarget } : {}),
    ...(targetSource ? { targetSource } : {}),
    ...(retainedExtension ? { retainedExtension } : {}),
    ...textSources,
    sourceText
  };
}
