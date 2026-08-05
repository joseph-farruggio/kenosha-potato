// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://kenoshapotato.com',
  // Trailing-slash-agnostic; static output by default.
  build: { format: 'directory' },
});
