import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './layout/AppShell'
import { ChatPage } from './pages/ChatPage'
import { VisionPage } from './pages/VisionPage'
import { LibraryPage } from './pages/LibraryPage'
import { AgentsPage } from './pages/AgentsPage'
import { ProfilePage } from './pages/ProfilePage'
import { MistakesPage } from './pages/MistakesPage'
import { PlansPage } from './pages/PlansPage'
import { NotFoundPage } from './pages/NotFoundPage'

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/chat" replace />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/vision" element={<VisionPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/agents" element={<AgentsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/mistakes" element={<MistakesPage />} />
        <Route path="/plans" element={<PlansPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
