import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { include: ['test/e2e/*.e2e.ts'], testTimeout: 420_000 + Number(process.env.ASCOLTO || 0) * 70_000, hookTimeout: 120000, fileParallelism: false, bail: 0 },
});
