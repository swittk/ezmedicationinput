import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter } from "../src";
import { resolveBodySiteLexeme } from "../src/body-site-grammar";

it("requires a definition only where the grammar requests a declared anatomical head", () => {
  const open = resolveBodySiteLexeme("unspecified region");
  expect(open?.displayText).toBe("unspecified region");
  expect(open?.definition).toBeUndefined();
  expect(resolveBodySiteLexeme("unspecified region", undefined, undefined, true)).toBeUndefined();
  for (const name of ["arm", "left ear", "the right eye", "ระหว่างนิ้ว"]) {
    const context = { bodySiteContext: "foot" };
    const site = resolveBodySiteLexeme(name, undefined, context);
    expect(site?.definition).toBeDefined();
    expect(resolveBodySiteLexeme(name, undefined, context, true)).toEqual(site);
  }
  const mapping = { graft: { text: "graft", routeHint: undefined } };
  expect(resolveBodySiteLexeme("graft", mapping, undefined, true)?.definition).toBe(mapping.graft);
});

it("still visits a provider on an unsuccessful anatomical lookup and propagates its exception", () => {
  const native = getInstructionActionLocaleAdapter("en");
  const marker = new Error("anatomical provider");
  const source = "1 tab PO BID";
  const before = parseSig(source);
  try {
    registerInstructionActionLocaleAdapter({ ...native, bodySiteObject(features) {
      if (features.kind === "nominal" && features.canonical === "tab") throw marker;
      return native.bodySiteObject!(features);
    } });
    expect(() => parseSig(source)).toThrow(marker);
  } finally { registerInstructionActionLocaleAdapter(native); }
  expect(parseSig(source)).toEqual(before);
});
