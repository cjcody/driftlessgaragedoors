import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const requireHostedTurnstileKey = {
  name: 'require-hosted-turnstile-key',
  apply: 'build',
  configResolved({ mode, envDir }) {
    if (process.env.NETLIFY !== 'true' || process.env.CONTEXT === 'dev') return;
    const key = loadEnv(mode, envDir, 'VITE_').VITE_TURNSTILE_SITE_KEY;
    if (!key?.trim() || /^[123]x0{20}(?:AA|AB|BB|FF)$/.test(key.trim()) ||
        key === 'replace-with-site-key') {
      throw new Error('Set a real VITE_TURNSTILE_SITE_KEY for this hosted Netlify build.');
    }
  }
};

export default defineConfig({
  plugins: [react(), requireHostedTurnstileKey],
  server: {
    open: true,
    host: '0.0.0.0',
    port: 5173,
    headers: {
      // Cache static assets for 1 year
      'Cache-Control': 'public, max-age=31536000, immutable'
    }
  },
  build: {
    // Enable code splitting for better caching
    rollupOptions: {
      output: {
        manualChunks: {
          // Separate vendor chunks for better caching
          vendor: ['react', 'react-dom'],
          router: ['react-router-dom'],
          carousel: ['react-responsive-carousel'],
          helmet: ['react-helmet-async']
        }
      }
    },
    // Optimize chunk size warnings
    chunkSizeWarningLimit: 1000,
    // Enable source maps for production debugging
    sourcemap: false,
    // Optimize CSS
    cssCodeSplit: true,
    // Minify CSS
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true
      }
    },
    // Ensure proper file extensions for production
    outDir: 'dist',
    assetsDir: 'assets'
  },
  // Optimize dependencies
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom']
  }
}) 