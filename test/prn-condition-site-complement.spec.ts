import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("conditional PRN on an application head that already took a Site complement", () => {
  it.each([
    ["Apply to the arm when itchy", "Apply the medication as needed for itch to the arm."],
    ["Apply cream to the rash when itchy", "Apply cream to rash as needed for itching."]
  ])("%s", (input, expected) => {
    const r: any = parseSig(input);
    expect(r.longText).toBe(expected);
  });
});
