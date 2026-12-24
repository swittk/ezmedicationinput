import {sourceRegion} from "../../kernel";
import {hardBoundaryPort} from "./terminal";
import {enclosureSources,outerOpening} from "../coordination/enclosures";
/** The common physical local sentence / parenthetic environment. Each
 * grammatical relationship chooses its own required left/right incidence. */
export const clinicalSourceRegion=sourceRegion(hardBoundaryPort,...enclosureSources);

/** A preceding overt governor owns the first physical opener it meets,
 * not an interior pair starting on the same normalized lexical token. */
export const adjacentEnclosure=sourceRegion(hardBoundaryPort,outerOpening).exact;
