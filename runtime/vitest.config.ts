import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Lifecycle tests spawn real daemon processes; each file must own its temp dir.
    fileParallelism: true,
    reporters: ['default'],
  },
});
