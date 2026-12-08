import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './shell/tokens.css'
import './shell/shell.css'
import { Boot } from './shell/boot.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boot />
  </StrictMode>,
)
