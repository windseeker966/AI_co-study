import ReactMarkdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'

/**
 * 把常见的 \( ... \) 行内公式和 \[ ... \] 块级公式统一成 remark-math 支持的 $ / $$ 定界符。
 * 代码块与行内代码中的内容保持不变。
 */
export function normalizeMath(source: string): string {
  const placeholders: string[] = []
  const hold = (text: string) => {
    const token = `\u0000MATHPLACEHOLDER${placeholders.length}\u0000`
    placeholders.push(text)
    return token
  }

  // 先把围栏代码块（``` / ~~~）整体替换为占位符
  const lines = source.split('\n')
  const kept: string[] = []
  let fence: string | null = null
  let block: string[] = []
  for (const line of lines) {
    if (fence) {
      block.push(line)
      if (line.trim().startsWith(fence)) {
        kept.push(hold(block.join('\n')))
        fence = null
        block = []
      }
      continue
    }
    const match = /^\s*(`{3,}|~{3,})/.exec(line)
    if (match) {
      fence = match[1]
      block = [line]
      continue
    }
    kept.push(line)
  }
  if (block.length) kept.push(block.join('\n'))

  // 保护行内代码
  let text = kept
    .join('\n')
    .replace(/(`+)([^`]*?)\1/g, (match) => hold(match))

  text = text
    // 独占一行的 \[ ... \] 作为块级公式，行内出现的 \[ ... \] 转为行内公式以免打断列表
    .replace(
      /^[ \t]*\\\[([\s\S]*?)\\\][ \t]*$/gm,
      (_, body: string) => `\n$$\n${body.trim()}\n$$\n`,
    )
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, body: string) => `$${body.trim()}$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, body: string) => `$${body.trim()}$`)

  // 还原占位符（嵌套占位符只需按逆序还原一次）
  for (let index = placeholders.length - 1; index >= 0; index -= 1) {
    text = text
      .split(`\u0000MATHPLACEHOLDER${index}\u0000`)
      .join(placeholders[index])
  }
  return text
}

export function Markdown({ children }: { children: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false }]]}
        components={{
          a: ({ children: text, ...props }) => (
            <a {...props} target="_blank" rel="noreferrer">
              {text}
            </a>
          ),
        }}
      >
        {normalizeMath(children)}
      </ReactMarkdown>
    </div>
  )
}
