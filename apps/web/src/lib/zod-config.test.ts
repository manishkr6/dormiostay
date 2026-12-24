import './zod-config';
import { config, z } from 'zod';
import { expect, it, vi } from 'vitest';
import entry from '../main.tsx?raw';

it('configures Zod before the first schema, so it never tries to evaluate code', () => {
  const evaluate = vi.fn(Function);
  vi.stubGlobal('Function', evaluate);
  try {
    expect(z.object({ name: z.string() }).parse({ name: 'Pema' })).toEqual({ name: 'Pema' });
    expect(evaluate).not.toHaveBeenCalled();

    // Control: without the setting, the same schema does make the attempt that the policy reports.
    config({ jitless: false });
    z.object({ name: z.string() });
    expect(evaluate).toHaveBeenCalledWith('');
  } finally {
    config({ jitless: true });
    vi.unstubAllGlobals();
  }
});

it('is the first import of the application', () => {
  expect(entry.split('\n')[0]).toBe("import './lib/zod-config';");
});
