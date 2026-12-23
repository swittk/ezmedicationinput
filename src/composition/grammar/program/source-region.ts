import {sourceRegion} from "../../kernel";
import {hardBoundaryPort} from "./terminal";
import {firstPair,pair} from "../coordination/enclosures";
/** The common physical local sentence / parenthetic environment. Each
 * grammatical relationship chooses its own required left/right incidence. */
export const clinicalSourceRegion=sourceRegion(hardBoundaryPort,firstPair,pair);
