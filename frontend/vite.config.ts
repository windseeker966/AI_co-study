/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// 前端默认使用内置 mock 数据运行；接入真实后端时设置 VITE_USE_MOCK=false，
// 并通过 VITE_API_BASE 指向 FastAPI 服务（默认 /api，由 dev server 代理到 8000 端口）。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  return {
    plugins: [react()],
    server: {
      // 固定监听 IPv4 回环地址：默认的 localhost 在部分 Windows 上只绑定 [::1]，导致 127.0.0.1 无法访问
      host: '127.0.0.1',
      port: 5173,
      proxy: {
        '/api': {
          target: env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
    },
    // 单元测试（Vitest）配置：模拟浏览器环境，测试文件放在 src 下，命名为 *.test.ts(x)
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      css: false,
      // 固定时区，避免日期相关用例在不同时区的机器 / CI 上结果不同
      env: { TZ: 'Asia/Shanghai' },
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/main.tsx', 'src/api/types.ts'],
      },
    },
  }
})
