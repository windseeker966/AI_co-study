import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ExplanationBody } from './VisionPage'

describe('ExplanationBody', () => {
  it('渲染 Markdown 标题、有序列表与 LaTeX 公式', () => {
    const text =
      '### 题意\n解方程 $2x+3=11$。\n### 思路\n1. 移项得 $2x=8$\n2. 两边除以 2 得 $x=4$'
    const { container } = render(<ExplanationBody text={text} />)

    expect(container.querySelector('h3')).toHaveTextContent('题意')
    expect(container.querySelectorAll('ol > li')).toHaveLength(2)
    expect(container.querySelectorAll('.katex')).toHaveLength(3)
    expect(container.textContent).not.toContain('###')
  })

  it('兼容 **小节**：内容 的分节格式并逐节分行', () => {
    const text = '**题意**：解方程\n**思路**：移项'
    const { container } = render(<ExplanationBody text={text} />)

    expect(container.querySelectorAll('p')).toHaveLength(2)
    expect(container.querySelectorAll('strong')).toHaveLength(2)
    expect(container.textContent).not.toContain('**')
  })
})
