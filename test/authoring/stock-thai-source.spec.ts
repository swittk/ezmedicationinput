import {it} from "vitest";
import {families,inspectConfigured} from "../../src/composition/registry";
import {verifyStandingTimeTape} from "./standing-time-certificate";

// This original source uses a distinct configured TH registry, not the
// retained EN installation. Run the same whole-tape checks in isolation.
it("bounds every real fixed-split standing-time row on the original Thai tape",()=>{
  verifyStandingTimeTape(inspectConfigured(families),"กิน 1 เม็ด ตอนเที่ยง.");
});
