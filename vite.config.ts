import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// 前端默认使用内置 mock 数据运行；接入真实后端时设置 VITE_USE_MOCK=false，
// 并通过 VITE_API_BASE 指向 FastAPI 服务（默认 /api，由 dev server 代理到 8000 端口）。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
  }
})
