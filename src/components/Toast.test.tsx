import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider, useToast } from './Toast'

/** 驱动组件：通过按钮调用 useToast().show，模拟页面里的调用方。 */
function Trigger({ message }: { message: string }) {
  const toast = useToast()
  return <button onClick={() => toast.show(message)}>触发 {message}</button>
}

function renderWithProvider(...messages: string[]) {
  return render(
    <ToastProvider>
      {messages.map((message) => (
        <Trigger key={message} message={message} />
      ))}
    </ToastProvider>,
  )
}

describe('ToastProvider / useToast', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('初始不显示提示', () => {
    renderWithProvider('已保存')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('调用 show 后显示提示，3 秒后自动消失', () => {
    renderWithProvider('已保存')
    fireEvent.click(screen.getByRole('button', { name: '触发 已保存' }))
    expect(screen.getByRole('status')).toHaveTextContent('已保存')

    act(() => {
      vi.advanceTimersByTime(2999)
    })
    expect(screen.queryByRole('status')).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('新提示替换旧提示，并重新计时', () => {
    renderWithProvider('第一条', '第二条')
    fireEvent.click(screen.getByRole('button', { name: '触发 第一条' }))
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    fireEvent.click(screen.getByRole('button', { name: '触发 第二条' }))
    expect(screen.getByRole('status')).toHaveTextContent('第二条')

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    // 若没有重新计时，第一条的定时器会在这里把提示关掉
    expect(screen.getByRole('status')).toHaveTextContent('第二条')
  })

  it('点击关闭按钮立即消失', () => {
    renderWithProvider('已保存')
    fireEvent.click(screen.getByRole('button', { name: '触发 已保存' }))
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('没有 Provider 时 useToast 返回空实现，不会报错', () => {
    render(<Trigger message="x" />)
    expect(() => fireEvent.click(screen.getByRole('button'))).not.toThrow()
  })
})
