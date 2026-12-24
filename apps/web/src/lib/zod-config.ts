import { config } from 'zod';

// Zod otherwise probes `Function("")` when it builds an object schema, which the script-src policy
// in render.yaml reports as a violation. This must run before any schema is built: main.tsx imports
// it first, and vite.config.ts keeps it in the Zod chunk so that also holds after code splitting.
config({ jitless: true });
