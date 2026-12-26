import { defineConfig } from 'vite';
// GitHub Pages は /ship_play/ 以下で配信されるので相対パスで出力する
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
