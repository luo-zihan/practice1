import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import './styles/global.css'
import App from './App.tsx'

// 使用 data router(而非純 BrowserRouter)是為了讓 /room/edit 能用 useBlocker
// 攔截所有離開路徑(頁內返回、底部導覽、瀏覽器返回鍵),App.tsx 內部仍用一般的
// <Routes>/<Route> 巢狀路由,行為與寫法完全不變。
const router = createBrowserRouter([
  { path: '*', element: <App /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
