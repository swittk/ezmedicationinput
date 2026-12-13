/** Invalidate vocabulary caches shared between operations on registration. */
export let providerRevision = 0;

export function changeProvider(): void { providerRevision++; }
