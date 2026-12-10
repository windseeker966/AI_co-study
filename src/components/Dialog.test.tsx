import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, Dialog } from './Dialog'

// jsdom 没有实现 <dialog> 的 showModal / close，这里补一个最小实现（桩）。
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})

const dialogEl = () => document.querySelector('dialog')!

describe('Dialog', () => {
  it('open=true 时以模态方式打开，显示标题、内容和底部', () => {
    render(
      <Dialog open title="重命名" onClose={() => {}} footer={<button>保存</button>}>
        正文
      </Dialog>,
    )
    expect(dialogEl().open).toBe(true)
    expect(screen.getByText('重命名')).toBeInTheDocument()
    expect(screen.getByText('正文')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument()
  })

  it('open 从 true 变为 false 时关闭', () => {
    const { rerender } = render(<Dialog open title="t" onClose={() => {}} />)
    rerender(<Dialog open={false} title="t" onClose={() => {}} />)
    expect(dialogEl().open).toBe(false)
  })

  it('没有 children / footer 时不渲染对应区域', () => {
    render(<Dialog open title="t" onClose={() => {}} />)
    expect(document.querySelector('.dialog__body')).toBeNull()
    expect(document.querySelector('.dialog__footer')).toBeNull()
  })

  it('点击右上角关闭按钮调用 onClose', async () => {
    const onClose = vi.fn()
    render(<Dialog open title="t" onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: '关闭', hidden: true }))
    expect(onClose).toHaveBeenCalled()
  })

  it('按 Esc（cancel 事件）时阻止浏览器默认关闭，交给 onClose 处理', () => {
    const onClose = vi.fn()
    render(<Dialog open title="t" onClose={onClose} />)
    const event = new Event('cancel', { cancelable: true })
    dialogEl().dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('ConfirmDialog', () => {
  it('默认按钮文案为“取消 / 确定”，点击分别回调', async () => {
    const onConfirm = vi.fn()
    const onClose = vi.fn()
    render(<ConfirmDialog open title="确认？" onConfirm={onConfirm} onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: '确定', hidden: true }))
    await userEvent.click(screen.getByRole('button', { name: '取消', hidden: true }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalled()
  })

  it('danger 时确认按钮为危险样式，并提示“此操作不可撤销”', () => {
    render(
      <ConfirmDialog open title="删除" danger confirmText="删除" onConfirm={() => {}} onClose={() => {}}>
        删除后无法恢复
      </ConfirmDialog>,
    )
    expect(screen.getByRole('button', { name: '删除', hidden: true })).toHaveClass('btn--danger')
    expect(screen.getByText('此操作不可撤销')).toBeInTheDocument()
  })

  it('loading 时确认按钮显示“处理中…”，两个按钮都不可点', () => {
    render(<ConfirmDialog open title="t" loading onConfirm={() => {}} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: '处理中…', hidden: true })).toBeDisabled()
    expect(screen.getByRole('button', { name: '取消', hidden: true })).toBeDisabled()
  })

  it('原生 close 事件也会调用 onClose', () => {
    const onClose = vi.fn()
    render(<ConfirmDialog open title="t" onConfirm={() => {}} onClose={onClose} />)
    fireEvent(dialogEl(), new Event('close'))
    expect(onClose).toHaveBeenCalled()
  })
})
