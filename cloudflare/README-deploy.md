# Sky Dash Cloudflare 部署說明

帳號：hsiaoyujui114@gmail.com（account id `1f7d566f914cb991d8d7b1fbd51aaca1`），
workers.dev 子網域 `hsiaoyujui114`。操作方式：Muse 的 cloudflare connector
（`/opt/hatch/bin/cloudflare execute`），每次寫入需要 Alan 按批准卡。

## 資源清單

| 資源 | 名稱 | 用途 |
| --- | --- | --- |
| Worker | `sky-dash-leaderboard` | 排行榜、防作弊 token、每日挑戰、玩家資料/成就、公告/活動、回放 |
| D1 | `sky-dash-leaderboard`（uuid `e97cf202-7a7b-48bd-bbfe-9e05766afaa0`） | scores/players/meta + daily_scores/profiles/replays/rate_limits |
| Worker | `sky-dash-rooms` | 多人房間（Durable Object `Room`，binding `ROOMS`） |
| KV | `sky-dash-config` | `announcement` 公告、`event` 活動設定 |
| R2 | `sky-dash-replays` | 回放檔案（**需先在 Dashboard 啟用 R2**；未啟用時回放存 D1） |
| Pages | `sky-dash` | 遊戲網站（`sky-dash.pages.dev`），GitHub Pages 版保留不動 |

## 部署順序（批准後執行）

1. 建 KV namespace `sky-dash-config`，記下 id。
2. （可選）Dashboard 啟用 R2 後建 bucket `sky-dash-replays`。
3. 部署 `sky-dash-rooms`（`rooms-worker.js`，metadata 含 DO binding +
   migrations `new_sqlite_classes: ["Room"]`），開 workers.dev subdomain。
4. 部署 `sky-dash-leaderboard`（`leaderboard-worker.js`，bindings：
   DB=D1、CONFIG=KV、REPLAYS=R2（若已啟用）），確認 subdomain 仍 enabled。
   新表由 Worker 第一次請求時自動建立（ensureSchema），舊資料不動。
5. KV 寫入：`announcement` = 歡迎詞；`event` =
   `{"eventName":"","coinMultiplier":1,"forceScene":""}`（活動預設關閉）。
6. Pages：跑 `cloudflare/deploy-pages.mjs`（或 connector 等效步驟）
   上傳 `dist/index.html`，確認 deployment 狀態與 `sky-dash.pages.dev`。

## 之後怎麼改公告/活動

到 Cloudflare Dashboard → Workers & Pages → KV → `sky-dash-config`：
- 改 `announcement` 的值，玩家開遊戲主選單就看到（清空就不顯示）。
- 改 `event`：例如 `{"eventName":"金幣週","coinMultiplier":2,"forceScene":"volcano"}`
  （forceScene 可填 space/castle/ice/volcano/city/forest，空字串=隨機）。

## 自訂網域

需要先買網域（Cloudflare Registrar 或其他註冊商），再到 Pages 專案
`sky-dash` → Custom domains 綁定。未購買前用 `sky-dash.pages.dev`。

## 防作弊相容策略

舊版前端送分不帶 token：寬限期接受但存 `verified=0`；新版帶 token
驗證時間/分數合理性，偽造 token 或分數太快會被拒（403），
同名同 IP 每分鐘超過 10 次送分回 429。之後確認大家都更新後，
可把無 token 改成拒絕。
