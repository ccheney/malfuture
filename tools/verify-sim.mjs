#!/usr/bin/env bun
/**
 * Compatibility runner forwarding legacy `bun tools/verify-sim.mjs` calls
 * to the parallel Vite+ test suites in `tests/*.test.ts`.
 */
import { execFileSync } from 'node:child_process';

execFileSync('bun', ['run', 'test'], { stdio: 'inherit' });
