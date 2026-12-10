import { render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { NotFoundPage } from '../pages/NotFoundPage'
import { PageMetaProvider, usePageMeta } from './pageMeta'
import { UnsavedProvider, useUnsavedCheck, useUnsavedGuard } from './unsaved'

describe('usePageMeta', () => {
  it('把页面标题和上下文传给 Provider，变化时重新上报', () => {
    const setMeta = vi.fn()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PageMetaProvider setMeta={setMeta}>{children}</PageMetaProvider>
    )
    const { rerender } = renderHook(({ title }) => usePageMeta(title, '上下文'), {
      wrapper,
      initialProps: { title: '对话' },
    })
    expect(setMeta).toHaveBeenLastCalledWith({ title: '对话', context: '上下文' })

    rerender({ title: '错题本' })
    expect(setMeta).toHaveBeenLastCalledWith({ title: '错题本', context: '上下文' })
  })

  it('没有 Provider 时不报错', () => {
    expect(() => renderHook(() => usePageMeta('x'))).not.toThrow()
  })
})

describe('未保存守卫 useUnsavedGuard / useUnsavedCheck', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <UnsavedProvider>{children}</UnsavedProvider>

  it('dirty=false 时允许离开，dirty=true 时阻止离开', () => {
    const { result, rerender } = renderHook(
      ({ dirty }) => {
        useUnsavedGuard(dirty)
        return useUnsavedCheck()
      },
      { wrapper, initialProps: { dirty: false } },
    )
    expect(result.current.canLeave()).toBe(true)

    rerender({ dirty: true })
    expect(result.current.canLeave()).toBe(false)

    rerender({ dirty: false })
    expect(result.current.canLeave()).toBe(true)
  })

  it('登记守卫的页面卸载后自动解除', () => {
    function Page() {
      useUnsavedGuard(true)
      return null
    }
    let check: ReturnType<typeof useUnsavedCheck> | null = null
    function Probe() {
      check = useUnsavedCheck()
      return null
    }
    const { rerender } = render(
      <UnsavedProvider>
        <Page />
        <Probe />
      </UnsavedProvider>,
    )
    expect(check!.canLeave()).toBe(false)

    rerender(
      <UnsavedProvider>
        <Probe />
      </UnsavedProvider>,
    )
    expect(check!.canLeave()).toBe(true)
  })

  it('没有 Provider 时默认允许离开', () => {
    const { result } = renderHook(() => useUnsavedCheck())
    expect(result.current.canLeave()).toBe(true)
  })
})

describe('NotFoundPage', () => {
  it('显示提示并上报页面标题，点击按钮回到对话页', async () => {
    const setMeta = vi.fn()
    render(
      <PageMetaProvider setMeta={setMeta}>
        <MemoryRouter
          initialEntries={['/unknown']}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
            <Route path="/chat" element={<div>对话页</div>} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </MemoryRouter>
      </PageMetaProvider>,
    )
    expect(screen.getByText('页面不存在')).toBeInTheDocument()
    expect(setMeta).toHaveBeenCalledWith({ title: '页面不存在', context: '路由或编号无效' })

    await userEvent.click(screen.getByRole('button', { name: '回到对话' }))
    expect(screen.getByText('对话页')).toBeInTheDocument()
  })
})
