import { describe, expect, it } from 'vitest'
import { wrapBareLatex } from './math'

describe('wrapBareLatex', () => {
  it('包裹 OCR 文本中的裸 LaTeX 片段', () => {
    const text =
      '已知函数 f(x)=ln(1+x)-x+\\frac{1}{2}x^2-kx^3，其中 0<k<\\frac{1}{3}。'
    expect(wrapBareLatex(text)).toBe(
      '已知函数 $f(x)=ln(1+x)-x+\\frac{1}{2}x^2-kx^3$，其中 $0<k<\\frac{1}{3}$。',
    )
  })

  it('包裹下标、上标与含 inf 的区间表达式', () => {
    const text = '设 x_1,x_2分别为 f(x)在区间(0,+\\infty)的极值点。'
    expect(wrapBareLatex(text)).toBe(
      '设 $x_1,x_2$分别为 f(x)在区间$(0,+\\infty)$的极值点。',
    )
  })

  it('支持 \\text{中文} 这类花括号内包含中文的公式', () => {
    expect(wrapBareLatex('比较 2x_1\\text{与}x_2的大小')).toBe(
      '比较 $2x_1\\text{与}x_2$的大小',
    )
  })

  it('已有的数学定界符保持不变', () => {
    const text = '行内 $a_1$ 与 \\(b^2\\)，以及 \\[c_3\\]'
    expect(wrapBareLatex(text)).toBe(text)
  })

  it('普通文本不被当作公式', () => {
    expect(wrapBareLatex('1+1等于几？(i) 证明题')).toBe('1+1等于几？(i) 证明题')
  })
})
