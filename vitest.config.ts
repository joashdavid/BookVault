import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    env: {
      // Both provider keys are stubbed so config modules load without secrets.
      JINA_API_KEY: 'test-jina-key',
      NVIDIA_API_KEY: 'test-nvidia-key',
      // Shrink retry backoff so failure-path tests stay fast.
      AI_RETRY_BASE_DELAY_MS: '5',
      AI_RETRY_MAX_DELAY_MS: '20',
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
