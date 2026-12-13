import { expect, it } from "vitest";
import {
  getBodySiteAdministrationTargetCount as targets, getInstructionActionLocaleAdapter,
  registerInstructionActionLocaleAdapter as register
} from "../src";

it("keeps bilateral site counts and explicit overrides across registered reads", () => {
  const native = getInstructionActionLocaleAdapter("en");
  expect(targets("both eyes")).toBe(2);
  try {
    register({ ...native, bodySiteObject(features) {
      return native.bodySiteObject!(features);
    } });
    expect(targets("both eyes")).toBe(2);
    expect(targets("both eyes")).toBe(2);
    expect(targets({ text: "both eyes", administrationTargetCount: 2 })).toBe(2);
    expect(targets({ text: "three lesions", administrationTargetCount: 3 })).toBe(3);
  } finally { register(native); }
  expect(targets("both eyes")).toBe(2);
});

it("keeps a coded spatial label distinct from bilateral sites across configured operations", () => {
  const native = getInstructionActionLocaleAdapter("en");
  const site = { coding: [{ code: "69536005:106233006=26216008", system: "http://snomed.info/sct" }] };
  try {
    register({ ...native, bodySiteSpatialText(...args) {
      return native.bodySiteSpatialText!(...args);
    } });
    expect(targets(site)).toBeUndefined();
    register({ ...native, bodySiteSpatialText(relation, target) {
      return relation + " " + target;
    } });
    expect(targets(site)).toBeUndefined();
    expect(targets("both eyes")).toBe(2);
  } finally { register(native); }
});
