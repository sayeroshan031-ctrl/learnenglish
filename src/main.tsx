import React, { Suspense, lazy } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { PAID_LOGIN_ENABLED } from './paid/config'
import './index.css'

// Loaded only when the paid-login flag is on; otherwise the app renders exactly as before.
const PaidGate = lazy(() => import('./paid/PaidGate'))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      {PAID_LOGIN_ENABLED ? (
        <Suspense fallback={null}>
          <PaidGate>
            <App />
          </PaidGate>
        </Suspense>
      ) : (
        <App />
      )}
    </BrowserRouter>
  </React.StrictMode>,
)
