import { Routes, Route, Navigate } from 'react-router-dom'
import Login from './pages/Login'
import Search from './pages/Search'
import Cv from './pages/Cv'
import Preferences from './pages/Preferences'
import JobPage from './pages/JobPage'
import CompanyPage from './pages/CompanyPage'
import Applied from './pages/Applied'
import PrivateRoute from './components/PrivateRoute'
import AppLayout from './components/AppLayout'

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/search" element={<PrivateRoute><AppLayout><Search /></AppLayout></PrivateRoute>} />
      <Route path="/cv" element={<PrivateRoute><AppLayout><Cv /></AppLayout></PrivateRoute>} />
      <Route path="/preferences" element={<PrivateRoute><AppLayout><Preferences /></AppLayout></PrivateRoute>} />
      <Route path="/applied" element={<PrivateRoute><AppLayout><Applied /></AppLayout></PrivateRoute>} />
      <Route path="/jobs/:id" element={<PrivateRoute><AppLayout><JobPage /></AppLayout></PrivateRoute>} />
      <Route path="/companies/:id" element={<PrivateRoute><AppLayout><CompanyPage /></AppLayout></PrivateRoute>} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}
