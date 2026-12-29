import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { mainTheme, registerTheme } from 'handsontable/themes'
import App from './App'
import './index.css'

// 表格使用深色文字和浅色业务高亮。让所有实例及其编辑器共用浅色主题。
registerTheme(mainTheme).setColorScheme('light')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
