import React, { Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { shareRouteFor } from './volume_report_route.js'

// Public share link (/r/<token>) is decided BEFORE the app is loaded: the app (and its login and data) is a lazy
// chunk that the public page never requests.
const App = React.lazy(() => import('./App.jsx'))
const PublicVolumeReport = React.lazy(() => import('./PublicVolumeReport.jsx'))
const token = shareRouteFor(window.location.pathname)

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      {token ? <PublicVolumeReport token={token} /> : <App />}
    </Suspense>
  </React.StrictMode>
)
