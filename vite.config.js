import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages 프로젝트 페이지 경로: https://<user>.github.io/dinner/
export default defineConfig({
  plugins: [react()],
  base: "/dinner/",
});
