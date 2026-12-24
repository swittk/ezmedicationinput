import {commonFinite,literal,oneOf} from "../../bounded";
/** A selected Object licenses transfer only when its original referent can
 * denote the prepared material AND its actual head still accepts a product.
 * Independent named, physical, or dietary objects close that argument. */
export type ObjectProductRole={productSlot:"neither"|"receive"};
export const objectProductRole={productSlot:oneOf("neither","receive")};
export const independentObject={productSlot:literal("neither")};
export const governedObjectRole={productSlot:commonFinite("productSlot","productSlot","neither","receive","supply","transform")};
// An actual selected non-theme Object also closes any implicit external
// medication reference. It is not itself a named drug, and remains eligible
// for publication as an ordinary care instruction.
export const occupiedOtherObject={medicationTheme:literal("occupied-other")};
