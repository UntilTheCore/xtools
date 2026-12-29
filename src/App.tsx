import { AppShell } from './app/AppShell'
import { useTheme } from './app/theme'

export default function App() {
  useTheme()
  return <AppShell />
}
