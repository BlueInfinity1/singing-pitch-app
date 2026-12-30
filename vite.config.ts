import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: { __FEATHERSING_ENABLE_AI__: process.env.FEATHERSING_ENABLE_AI === '1' },
  base: './',
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'audio', test: /[\\/]node_modules[\\/](?:tone|standardized-audio-context|@tonejs)[\\/]/ },
            { name: 'react', test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
});
