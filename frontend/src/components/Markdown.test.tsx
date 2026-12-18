import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Markdown } from './Markdown'

describe('Markdown', () => {
  it('渲染加粗与有序列表', () => {
    const { container } = render(<Markdown>{'1. **直接代入**\n2. 洛必达'}</Markdown>)
    expect(container.querySelector('strong')).toHaveTextContent('直接代入')
    expect(container.querySelectorAll('ol > li')).toHaveLength(2)
  })

  it('支持 GFM 表格', () => {
    render(<Markdown>{'| 方法 | 适用 |\n| --- | --- |\n| 洛必达 | 0/0 |'}</Markdown>)
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '洛必达' })).toBeInTheDocument()
  })

  it('链接在新标签页打开，并带 rel="noreferrer"', () => {
    render(<Markdown>{'[参考](https://example.com)'}</Markdown>)
    const link = screen.getByRole('link', { name: '参考' })
    expect(link).toHaveAttribute('href', 'https://example.com')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noreferrer')
  })

  it('不渲染原始 HTML（防止 XSS）', () => {
    const { container } = render(<Markdown>{'<img src=x onerror="alert(1)">'}</Markdown>)
    expect(container.querySelector('img')).toBeNull()
  })
})
