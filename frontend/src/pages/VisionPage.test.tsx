import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MathText } from '../components/Markdown'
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

  it('渲染真实模型返回的多级标题、列表与行内/块级公式', () => {
    const text = [
      '### 1. 计算极限\\(\\lim_{x\\to 0}\\frac{1}{x}(\\frac{1}{\\sin x}-\\frac{1}{\\tan x})\\)',
      '#### 依据与思路',
      '这个极限涉及到三角函数的极限，需要利用三角函数的性质和等价无穷小来化简表达式。',
      '#### 步骤',
      '1. **化简表达式**: \\[ \\frac{1}{x}\\left(\\frac{1}{\\sin x} - \\frac{1}{\\tan x}\\right) = \\frac{1}{x}\\left(\\frac{1-\\cos x}{\\sin x}\\right) \\]',
      '2. **化简分子**: \\(\\frac{1-\\cos x}{x\\sin x}\\)',
    ].join('\n')
    const { container } = render(<ExplanationBody text={text} />)

    expect(container.querySelector('h3')).toHaveTextContent('1. 计算极限')
    expect(container.querySelectorAll('h4')).toHaveLength(2)
    expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(3)
    expect(container.textContent).not.toContain('###')
    expect(container.textContent).not.toContain('\\(')
  })
})

describe('MathText', () => {
  it('渲染 OCR 题干中的裸 LaTeX 并保留换行', () => {
    const text =
      '3.（2025·全国二卷）已知函数 f(x)=ln(1+x)-x+\\frac{1}{2}x^2-kx^3，其中 0<k<\\frac{1}{3}。\n(1)证明：f(x)在区间(0,+\\infty)存在唯一的极值点；\n(2)设 x_1,x_2分别为 f(x)的极值点和零点。'
    const { container } = render(<MathText>{text}</MathText>)

    expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(4)
    const rendered = container.querySelector('.katex-html')?.textContent ?? ''
    expect(rendered).not.toContain('\\frac')
    expect(container.querySelectorAll('br').length).toBeGreaterThanOrEqual(2)
  })
})
