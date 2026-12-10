import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  Badge,
  Button,
  CharCount,
  Collapsible,
  CopyChip,
  EmptyState,
  Field,
  InlineError,
  Input,
  PageHeading,
  Pagination,
  ProgressBar,
  Segmented,
  Select,
  SkeletonLines,
  SliderRow,
  StatCard,
  Switch,
  Tabs,
  Textarea,
} from './ui'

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

  it('loading 且没有 loadingText 时仍显示原文字', () => {
    render(<Button loading>保存</Button>)
    expect(screen.getByRole('button')).toHaveTextContent('保存')
  })

  it('根据 variant 添加样式类', () => {
    render(<Button variant="danger">删除</Button>)
    expect(screen.getByRole('button', { name: '删除' })).toHaveClass('btn', 'btn--danger')
  })

  it('默认 type=button、variant=secondary，可设置小尺寸和撑满', () => {
    render(
      <Button size="sm" block className="extra">
        x
      </Button>,
    )
    const button = screen.getByRole('button')
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toHaveClass('btn--secondary', 'btn--sm', 'btn--block', 'extra')
    expect(button).not.toHaveAttribute('aria-busy')
  })

  it('有 icon 时渲染图标', () => {
    const { container } = render(<Button icon="plus">新建</Button>)
    expect(container.querySelector('svg')).not.toBeNull()
  })
})

describe('Field / Input / Textarea / Select', () => {
  it('label 与输入框关联，可通过标签找到输入框', () => {
    render(
      <Field label="名称" htmlFor="name" hint="最多 30 字">
        <Input id="name" />
      </Field>,
    )
    expect(screen.getByLabelText('名称')).toBeInstanceOf(HTMLInputElement)
    expect(screen.getByText('最多 30 字')).toBeInTheDocument()
  })

  it('有 error 时显示错误并隐藏 hint', () => {
    render(
      <Field label="名称" hint="提示" error="名称不能为空">
        <Input invalid />
      </Field>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('名称不能为空')
    expect(screen.queryByText('提示')).toBeNull()
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('textbox')).toHaveClass('input--invalid')
  })

  it('没有 label 和 aside 时不渲染标题行', () => {
    const { container } = render(
      <Field>
        <Input />
      </Field>,
    )
    expect(container.querySelector('.field__row')).toBeNull()
  })

  it('Input / Textarea / Select 支持 ref 转发', () => {
    const inputRef = createRef<HTMLInputElement>()
    const textareaRef = createRef<HTMLTextAreaElement>()
    const selectRef = createRef<HTMLSelectElement>()
    render(
      <>
        <Input ref={inputRef} />
        <Textarea ref={textareaRef} invalid />
        <Select ref={selectRef} invalid>
          <option>a</option>
        </Select>
      </>,
    )
    expect(inputRef.current).toBeInstanceOf(HTMLInputElement)
    expect(textareaRef.current).toHaveClass('textarea--invalid')
    expect(selectRef.current).toHaveAttribute('aria-invalid', 'true')
  })

  it('输入内容会触发 onChange', async () => {
    const onChange = vi.fn()
    render(<Input aria-label="名称" onChange={onChange} />)
    await userEvent.type(screen.getByLabelText('名称'), 'ab')
    expect(onChange).toHaveBeenCalledTimes(2)
  })
})

describe('CharCount', () => {
  it.each([
    [29, false],
    [30, false],
    [31, true],
  ])('%i / 30 是否超限：%s', (value, over) => {
    const { container } = render(<CharCount value={value} max={30} />)
    expect(container.firstChild).toHaveTextContent(`${value} / 30`)
    expect(container.firstChild).toHaveProperty('className', over ? 'char-count char-count--over' : 'char-count')
  })
})

describe('Switch', () => {
  it('点击后回调取反后的值', async () => {
    const onChange = vi.fn()
    render(<Switch checked={false} onChange={onChange} label="画像采集" />)
    const toggle = screen.getByRole('switch', { name: '画像采集' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(toggle)
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('busy 或 disabled 时不可点击', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<Switch checked onChange={onChange} label="x" busy />)
    expect(screen.getByRole('switch')).toBeDisabled()
    expect(screen.getByRole('switch')).toHaveAttribute('aria-busy', 'true')
    rerender(<Switch checked onChange={onChange} label="x" disabled />)
    await userEvent.click(screen.getByRole('switch'))
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('Badge / StatCard / EmptyState / PageHeading', () => {
  it('Badge 按 tone 加样式，默认 neutral', () => {
    render(
      <>
        <Badge>默认</Badge>
        <Badge tone="danger">失败</Badge>
      </>,
    )
    expect(screen.getByText('默认')).toHaveClass('badge--neutral')
    expect(screen.getByText('失败')).toHaveClass('badge--danger')
  })

  it('StatCard 显示数值、单位和说明', () => {
    render(<StatCard label="正确率" value={74} unit="%" caption="近 30 天" />)
    expect(screen.getByText('正确率')).toBeInTheDocument()
    expect(screen.getByText('%')).toBeInTheDocument()
    expect(screen.getByText('近 30 天')).toBeInTheDocument()
  })

  it('EmptyState 渲染标题、提示和操作', () => {
    render(<EmptyState title="暂无数据" hint="先上传文档" action={<button>上传</button>} icon="book" />)
    expect(screen.getByText('暂无数据')).toBeInTheDocument()
    expect(screen.getByText('先上传文档')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '上传' })).toBeInTheDocument()
  })

  it('PageHeading 只在有 actions 时渲染操作区', () => {
    const { container, rerender } = render(<PageHeading title="错题本" />)
    expect(container.querySelector('.row')).toBeNull()
    rerender(<PageHeading title="错题本" hint="共 126 道" actions={<button>导出</button>} />)
    expect(screen.getByText('共 126 道')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '导出' })).toBeInTheDocument()
  })
})

describe('Tabs / Segmented', () => {
  const items = [
    { key: 'a', label: '全部' },
    { key: 'b', label: '已掌握' },
  ] as const

  it('Tabs 标记当前项，点击时回调 key', async () => {
    const onChange = vi.fn()
    render(<Tabs items={[...items]} value="a" onChange={onChange} ariaLabel="筛选" />)
    expect(screen.getByRole('tab', { name: '全部' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: '已掌握' })).toHaveAttribute('aria-selected', 'false')
    await userEvent.click(screen.getByRole('tab', { name: '已掌握' }))
    expect(onChange).toHaveBeenCalledWith('b')
  })

  it('Segmented 用 aria-pressed 标记当前项，disabled 时不可点', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<Segmented items={[...items]} value="b" onChange={onChange} />)
    expect(screen.getByRole('button', { name: '已掌握' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: '全部' }))
    expect(onChange).toHaveBeenCalledWith('a')

    rerender(<Segmented items={[...items]} value="b" onChange={onChange} disabled />)
    expect(screen.getByRole('button', { name: '全部' })).toBeDisabled()
  })
})

describe('SliderRow', () => {
  it('拖动时以数字回调新值', () => {
    const onChange = vi.fn()
    render(<SliderRow label="温度" value={0.7} min={0} max={1.5} step={0.1} onChange={onChange} />)
    const slider = screen.getByLabelText('温度')
    fireEvent.change(slider, { target: { value: '1.2' } })
    expect(onChange).toHaveBeenCalledWith(1.2)
  })

  it('display 优先于原始值显示', () => {
    render(<SliderRow label="时长" value={60} min={15} max={240} step={15} onChange={() => {}} display="1 小时" />)
    expect(screen.getByText('1 小时')).toBeInTheDocument()
  })
})

describe('ProgressBar', () => {
  it.each([
    [-10, 0],
    [42.4, 42],
    [150, 100],
  ])('值 %f 被限制为 %i', (value, expected) => {
    render(<ProgressBar value={value} label="进度" />)
    const bar = screen.getByRole('progressbar', { name: '进度' })
    expect(bar).toHaveAttribute('aria-valuenow', String(expected))
    expect(bar.firstChild).toHaveStyle({ width: `${expected}%` })
  })
})

describe('InlineError', () => {
  it('只在提供回调时显示“重试”和“关闭”', async () => {
    const onRetry = vi.fn()
    const onDismiss = vi.fn()
    const { rerender } = render(<InlineError message="加载失败" />)
    expect(screen.queryByRole('button')).toBeNull()

    rerender(<InlineError message="加载失败" onRetry={onRetry} retryText="再试一次" onDismiss={onDismiss} />)
    await userEvent.click(screen.getByRole('button', { name: '再试一次' }))
    await userEvent.click(screen.getByRole('button', { name: '关闭提示' }))
    expect(onRetry).toHaveBeenCalledOnce()
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})

describe('SkeletonLines', () => {
  it('渲染指定行数，最后一行较短', () => {
    const { container } = render(<SkeletonLines rows={3} />)
    const lines = container.querySelectorAll('.skeleton-line')
    expect(lines).toHaveLength(3)
    expect(lines[2]).toHaveStyle({ width: '62%' })
  })
})

describe('Pagination', () => {
  it('显示页码与总数，第一页禁用“上一页”', () => {
    render(<Pagination page={1} pageSize={10} total={25} onChange={() => {}} />)
    expect(screen.getByText(/第 1 \/ 3 页 · 共 25 条/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '上一页' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '下一页' })).toBeEnabled()
  })

  it('最后一页禁用“下一页”，点击“上一页”回调 page - 1', async () => {
    const onChange = vi.fn()
    render(<Pagination page={3} pageSize={10} total={25} onChange={onChange} />)
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: '上一页' }))
    expect(onChange).toHaveBeenCalledWith(2)
  })

  it('总数为 0 时也至少显示 1 页（边界值）', () => {
    render(<Pagination page={1} pageSize={10} total={0} onChange={() => {}} />)
    expect(screen.getByText(/第 1 \/ 1 页/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled()
  })

  it('disabled 时两个按钮都不可用', () => {
    render(<Pagination page={2} pageSize={10} total={30} onChange={() => {}} disabled />)
    expect(screen.getByRole('button', { name: '上一页' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled()
  })
})

describe('CopyChip', () => {
  afterEach(() => {
    vi.useRealTimers()
    // 删除测试中注入的 clipboard 桩
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  function stubClipboard(writeText: (text: string) => Promise<void>) {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(writeText) } })
    return navigator.clipboard.writeText as ReturnType<typeof vi.fn>
  }

  it('点击后复制文本，显示“已复制”，1.2 秒后恢复', async () => {
    vi.useFakeTimers()
    const writeText = stubClipboard(() => Promise.resolve())
    render(<CopyChip text="x^2" label="公式" />)
    const chip = screen.getByRole('button', { name: '复制公式 x^2' })
    expect(chip).toHaveTextContent('公式')

    await act(async () => {
      fireEvent.click(chip)
    })
    expect(writeText).toHaveBeenCalledWith('x^2')
    expect(chip).toHaveTextContent('已复制')

    await act(async () => {
      vi.advanceTimersByTime(1200)
    })
    expect(chip).toHaveTextContent('公式')
  })

  it('剪贴板不可用时不报错，保持原文', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')))
    render(<CopyChip text="x^2" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })
    expect(screen.getByRole('button')).toHaveTextContent('x^2')
  })
})

describe('Collapsible', () => {
  it('defaultOpen 控制初始展开状态', () => {
    const { container, rerender } = render(<Collapsible summary="详情">内容</Collapsible>)
    expect(container.querySelector('details')).not.toHaveAttribute('open')
    rerender(
      <Collapsible summary="详情" defaultOpen>
        内容
      </Collapsible>,
    )
    expect(container.querySelector('details')).toHaveAttribute('open')
  })
})
