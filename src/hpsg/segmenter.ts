export interface HpsgSigSegment {
  text: string;
  start: number;
  end: number;
  /** A trailing duration on the next heterogeneous dose applies to this sibling too. */
  inheritTrailingDurationFromNext?: boolean;
}
