import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import searchIndex from './src/integrations/search-index.mjs';
import mobilePhotos from './src/integrations/mobile-photos.mjs';

export default defineConfig({
  site: 'https://i-feel.co.il',
  integrations: [tailwind(), searchIndex(), mobilePhotos()],
  // Include route styles in the first response to avoid mobile CSS round trips.
  build: { inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
  output: 'static'
});
