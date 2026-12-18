import { useNavigate } from 'react-router-dom'
import { Button, EmptyState } from '../components/ui'
import { usePageMeta } from '../layout/pageMeta'

export function NotFoundPage() {
  usePageMeta('页面不存在', '路由或编号无效')
  const navigate = useNavigate()
  return (
    <EmptyState
      icon="help"
      title="页面不存在"
      hint="链接可能已失效，或对应的资源已被删除。"
      action={
        <Button variant="primary" onClick={() => navigate('/chat')}>
          回到对话
        </Button>
      }
    />
  )
}
