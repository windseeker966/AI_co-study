// 全局测试初始化：为 expect 扩展 DOM 断言（toBeInTheDocument、toBeDisabled 等），
// 并在每个用例结束后卸载渲染的组件，避免用例之间互相影响。
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Node 22+ 自带实验性的 localStorage / sessionStorage 全局变量，未传 --localstorage-file 时为 undefined，
// 会覆盖 jsdom 提供的实现。这里统一改回 jsdom 的 Storage，保证在 Node 20 ~ 26 下行为一致。
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window
if (jsdomWindow) {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, key, { configurable: true, value: jsdomWindow[key] })
  }
}

afterEach(() => {
  cleanup()
})
