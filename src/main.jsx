import React, { Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { shareRouteFor } from './volume_report_route.js'
import { isQuickRoute } from './diesel_quick_logic.js'

// Public share link (/r/<token>) is decided BEFORE the app is loaded: the app (and its login and data) is a lazy
// chunk that the public page never requests.
const App = React.lazy(() => import('./App.jsx'))
const PublicVolumeReport = React.lazy(() => import('./PublicVolumeReport.jsx'))
const DieselQuick = React.lazy(() => import('./DieselQuick.jsx'))
const token = shareRouteFor(window.location.pathname)
const quick = isQuickRoute(window.location.pathname)

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      {quick ? <DieselQuick /> : token ? <PublicVolumeReport token={token} /> : <App />}
    </Suspense>
  </React.StrictMode>
)
