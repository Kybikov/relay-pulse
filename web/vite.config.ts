import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name]-[hash]-r3.js',
        chunkFileNames: 'assets/[name]-[hash]-r3.js',
        assetFileNames: 'assets/[name]-[hash]-r3.[ext]',
        manualChunks: {
          react: ['react', 'react-dom'],
          motion: ['motion'],
          icons: ['@hugeicons/react', '@hugeicons/core-free-icons'],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': 'http://localhost:8090',
    },
  },
})
