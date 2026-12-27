import { defineConfig } from 'vite';

// Relative paths let the same build run on GitHub Pages and inside the
// Android app.
export default defineConfig({ base: './' });
