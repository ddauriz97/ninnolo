import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { include: ['test/e2e/*.e2e.ts'], testTimeout: 480_000 + Number(process.env.ASCOLTO || 0) * 70_000, hookTimeout: 240000, fileParallelism: false, bail: 0 },
});
