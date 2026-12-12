import { expect, it } from "vitest";
import {
  getBodySiteAdministrationTargetCount as targets, getInstructionActionLocaleAdapter,
  registerInstructionActionLocaleAdapter as register
} from "../src";

it("does not hide a registered action callback behind a native target count or a previous provider call", () => {
  const native = getInstructionActionLocaleAdapter("en");
  expect(targets("both eyes")).toBe(2);
  let reads = 0;
  const marker = new Error("second object read");
  try {
    register({ ...native, bodySiteObject(features) {
      if (++reads === 2) throw marker;
      return native.bodySiteObject!(features);
    } });
    expect(targets("both eyes")).toBe(2);
    expect(reads).toBe(1);
    expect(() => targets("both eyes")).toThrow(marker);
    expect(targets("both eyes")).toBe(2);
    expect(reads).toBe(3);
    expect(targets({ text: "both eyes", administrationTargetCount: 2 })).toBe(2);
    expect(reads).toBe(3);
  } finally { register(native); }
  expect(targets("both eyes")).toBe(2);
});

it("re-evaluates a coded spatial label across reads and replacement inside a callback", () => {
  const native = getInstructionActionLocaleAdapter("en");
  const site = { coding: [{ code: "69536005:106233006=26216008", system: "http://snomed.info/sct" }] };
  const calls: string[] = [];
  try {
    register({ ...native, bodySiteSpatialText(...args) {
      calls.push("first");
      register({ ...native, bodySiteSpatialText(...next) {
        calls.push("next");
        return native.bodySiteSpatialText!(...next);
      } });
      targets(site);
      return native.bodySiteSpatialText!(...args);
    } });
    expect(targets(site)).toBeUndefined();
    expect(targets(site)).toBeUndefined();
    expect(calls).toEqual(["first", "next", "next"]);
  } finally { register(native); }
});
