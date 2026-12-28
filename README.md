# 個人開發作品集

2026-12-28 整理的 12 份原始碼快照。每個目錄獨立使用，請先切換至對應目錄。部分作品仍在開發，尚未逐一驗證執行環境。

## 網頁與行動應用

先執行 `npm ci`，再依下表啟動。行動專案保留跨平台程式碼，未收錄本機 Android 工程及簽章。

| 作品 | 功能 | 開發指令 |
|---|---|---|
| [AI 履歷檢查](ai-resume-check) | Next.js、PDF 文字擷取與履歷建議，安裝時產生 PDF.js 資源。AI 功能需自備金鑰。 | `npm run dev` |
| [創作者工作台](creator-workspace-app) | Expo、Drizzle，內容系列、企劃管理與分層測試 | `npm start` |
| [體重管理夥伴](weight-companion-app) | React、Vite，日曆紀錄、圖表與貓咪互動 | `npm run dev` |
| [Project OS](project-os) | Expo 專案管理介面原型，含今日、專案與個人頁 | `npm start` |
| [小工具集](first-tools) | Next.js 卡片與抽選工具 | `npm run dev` |

## Python

有 requirements.txt 的作品可在獨立虛擬環境執行 `python -m pip install -r requirements.txt`。

- [Freelance Studio](Freelance-Studio) 管理接案、款項及收入，執行 `python -m streamlit run app.py`。未附個人帳務資料。
- [桌面寵物](DesktopPetPython) 使用 PySide6 與分層圖片，在 Windows 執行 `python main.py`。
- [Gapminder 視覺化練習](gapminder_clone) 使用 pandas、SQLite 與 Plotly。依 environment.yml 建立環境，另備 create_gapminder_db.py 列出的四份 CSV。
- [Automation Studio](Automation-Studio) 開發中的路徑、指令與語法檢查工具。收錄 hooks 和測試。
- [Night Shift Agent](Night-Shift-Agent) 收錄工作區檢查、任務管理、QA 流程與測試。未附本機環境、規格或執行紀錄。

## Unity 腳本選集

僅收錄自訂 C# 腳本，需搭配原 Unity 場景、套件與素材。

- [PW Seventh Bureau](PW-Seventh-Bureau) 對話節點、分支選項、敘事狀態與選單場景編輯工具。
- [桌面寵物 Unity 版](DesktopPetUnity) Windows 透明視窗控制。
