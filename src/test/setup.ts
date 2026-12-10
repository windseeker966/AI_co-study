// 全局测试初始化：为 expect 扩展 DOM 断言（toBeInTheDocument、toBeDisabled 等），
// 并在每个用例结束后卸载渲染的组件，避免用例之间互相影响。
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
})
