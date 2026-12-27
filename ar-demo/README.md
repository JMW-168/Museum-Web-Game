# 新丁粄 AR 示範

純靜態網頁，不需建置，也沒有後端。手機瀏覽器要開相機，網址必須是 HTTPS。

- 電腦快速試玩：在本資料夾執行 `python -m http.server 8765`，用 Chrome 開 <http://localhost:8765/>，把圖卡放到視訊鏡頭前。
- 手機測試：<https://jmw-168.github.io/Museum-Web-Game/ar-demo/>
- 圖卡：`marker-card.pdf`，用霧面紙、以實際大小列印。
- 網址加 `?cam=low` 會改用較低的相機解析度（要求 640×480），畫面卡頓時可比較。

## 與主遊戲的關係
本頁獨立於主遊戲，遊戲選單沒有連結。根目錄的 `sw.js` 會略過 `ar-demo/`，避免把這裡的網址換成遊戲首頁；移動資料夾時要一併修改。

## 暫用內容
阿婆與龜紋圖取自森美蘭版遊戲。解說文字依《田野調查報告》撰寫，尚待館方審定。

## 修改程式
原始碼在 `source/`。執行 `npm install` 後執行 `npm run build`，會重新產生 `app.js`。

## 換圖卡
`assets/target.mind` 只認得這張花布圖。換圖後要用 MindAR 的 Image Targets Compiler 重新產生。
