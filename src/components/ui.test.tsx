import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Button } from './ui'

describe('Button', () => {
  it('点击时触发 onClick', async () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>提交</Button>)

    await userEvent.click(screen.getByRole('button', { name: '提交' }))

    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('loading 时禁用并显示加载文案', async () => {
    const onClick = vi.fn()
    render(
      <Button loading loadingText="提交中…" onClick={onClick}>
        提交
      </Button>,
    )

    const button = screen.getByRole('button')
    expect(button).toBeDisabled()
    expect(button).toHaveTextContent('提交中…')
    expect(button).toHaveAttribute('aria-busy', 'true')

    await userEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('根据 variant 添加样式类', () => {
    render(<Button variant="danger">删除</Button>)
    expect(screen.getByRole('button', { name: '删除' })).toHaveClass('btn', 'btn--danger')
  })
})
