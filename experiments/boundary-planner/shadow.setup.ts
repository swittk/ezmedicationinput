import { vi } from 'vitest';

// Test-only dependency substitution: production source and public exports remain untouched.
vi.mock('../../src/regimen/planner', async importOriginal => {
  const planner = await import('./planner');
  return { ...await importOriginal<object>(), parseSigSegments: planner.parseSigSegments };
});
