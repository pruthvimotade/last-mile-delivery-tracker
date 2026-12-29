import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from "path"

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { VITE_API_URL } = loadEnv(mode, process.cwd())
  if (process.env.VERCEL === "1") {
    const url = VITE_API_URL && URL.parse(VITE_API_URL)
    if (!url || url.protocol !== "https:" || url.pathname === "/" || url.search || url.hash || url.username || url.password) {
      throw new Error("Set VITE_API_URL to the deployed HTTPS API including its prefix, e.g. https://api.example.com/api/v1")
    }
  }
  return {
    server: { proxy: { "/api": "http://localhost:4000" } },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  }
})
