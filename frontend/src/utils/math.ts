const EXISTING_MATH =
  /(\$\$[\s\S]*?\$\$|\$[^$\n]*?\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])/g
const MATH_TRIGGER = /\\[A-Za-z]+|\\[,;!]|[_^]/g
const MATH_CHAR = /[A-Za-z0-9+\-*/=<>()[\]{}^_,.|\\]/

/**
 * 把 OCR 识别出的裸 LaTeX 片段（如 \frac、\infty、x_1）用 $...$ 包裹，
 * 以便交给 Markdown/KaTeX 渲染。已有的 $...$、\(...\)、\[...\] 保持不变。
 */
export function wrapBareLatex(text: string): string {
  return text
    .split(EXISTING_MATH)
    .map((part, index) => (index % 2 === 1 ? part : wrapPlain(part)))
    .join('')
}

function wrapPlain(segment: string): string {
  let result = ''
  let cursor = 0
  const trigger = new RegExp(MATH_TRIGGER.source, 'g')
  let match: RegExpExecArray | null
  while ((match = trigger.exec(segment))) {
    const position = match.index
    if (position < cursor) continue

    let start = position
    let depth = 0
    while (start > 0) {
      const char = segment[start - 1]
      if (char === '}') {
        depth += 1
        start -= 1
        continue
      }
      if (char === '{') {
        if (depth === 0) break
        depth -= 1
        start -= 1
        continue
      }
      if (depth > 0 || MATH_CHAR.test(char)) {
        start -= 1
        continue
      }
      break
    }

    let end = position + match[0].length
    depth = 0
    while (end < segment.length) {
      const char = segment[end]
      if (char === '{') {
        depth += 1
        end += 1
        continue
      }
      if (char === '}') {
        if (depth === 0) break
        depth -= 1
        end += 1
        continue
      }
      if (depth > 0 || MATH_CHAR.test(char)) {
        end += 1
        continue
      }
      break
    }

    if (start < cursor) start = cursor
    if (end <= start) continue
    result += segment.slice(cursor, start)
    result += `$${segment.slice(start, end)}$`
    cursor = end
    trigger.lastIndex = Math.max(trigger.lastIndex, end)
  }
  result += segment.slice(cursor)
  return result
}
