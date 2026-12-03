#!/usr/bin/env node
/**
 * Compatibility runner forwarding legacy `node tools/verify-sim.mjs` calls
 * to the parallel Vitest domain suites in `tests/*.test.js`.
 */
import { execFileSync } from 'node:child_process';

execFileSync('npx', ['vitest', 'run'], { stdio: 'inherit' });
