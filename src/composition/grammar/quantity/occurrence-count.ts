import {boundedPort,oneOf} from "../../bounded";
import type {Source} from "../action/terms";

/** A count is neither a frequency nor a dose until selected by a period or
 * by an independently licensed per-recipient unit. "Twice" can supply a
 * frequency, but is not the classified "2 times" amount. */
export interface OccurrenceCount {readonly n:number;readonly high?:number;readonly source:Source}
export const occurrenceCount=boundedPort<{integral:boolean;countNoun:boolean},OccurrenceCount>(
  "quantity.occurrence-count",{integral:oneOf(false,true),countNoun:oneOf(false,true)});
