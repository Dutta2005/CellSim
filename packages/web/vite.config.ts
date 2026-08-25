import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    open: true,
  },
  // @cellsim/sim-core is a workspace package shipping untranspiled ESM source.
  // Excluding it from pre-bundling means edits to the simulation core hot-reload
  // straight into the app rather than being cached as a prebuilt dependency.
  optimizeDeps: {
    exclude: ['@cellsim/sim-core'],
  },
});
