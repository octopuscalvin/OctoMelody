# OctoMelody 哼歌記譜

即刻錄低突然諗到嘅旋律 → 自動轉五線譜／MIDI → 用鋼琴、弦樂等播返 → 微調 → 匯出俾 AI 作曲。

純 HTML/JS PWA，唔使 build，可以加到電話主畫面當 App 用，離線都用得。資料存喺部機（IndexedDB）。

## 功能（第 1 期）
- 🎙 一撳即錄，即時顯示音名同音高曲線；可以揀 4/4 或 3/4 拍；節拍器（預備一小節）可以揀 📳 震動＋閃燈、💡 只閃燈或者 🔊 聲音，轉譜時會略過節拍聲／震動聲
- 🐙 右下角八爪魚會浮下浮下、眨眼，跟住你喺邊頁講使用貼士；撳佢會講另一句
- 📲 頂欄「安裝」掣同提示橫額，一撳裝成 App（iPhone 會教你用「加入主畫面」）
- 🎼 自動轉譜：YIN 音高偵測、自動修正走音偏差、分音符、量化、估調性、自動揀高／低音譜號
- 🎹 回放：鋼琴、弦樂、長笛、結他、音樂盒（內置合成，離線可用）；循環、疊原聲對照、拍子
- ✏️ 編輯：鋼琴捲簾拖拉、半音／八度升降、移前移後、長短、切開、加音、刪除、復原／重做、全段轉調
- 📁 管理：未分類收集箱 → 歌曲 → 旋律片段，可以搬、排序、寫備註
- 📤 匯出：MIDI（單段／成首）、樂器版 WAV、原聲 WAV、ABC 樂譜、AI 創作簡報（複製去 ChatGPT／Claude 等）
- 💾 全部備份／還原（.json）

網址：https://octopuscalvin.github.io/OctoMelody/

## 本機測試
```
python tools/serve.py
```
開 http://localhost:5517 。麥克風要 https 或 localhost 先用到。

## 放上網（同 OctoMedGatcha 一樣用 GitHub Pages）
將成個資料夾 push 上 GitHub repo，開 Pages 就得。所有路徑都係相對路徑，放喺子路徑都冇問題。
更新程式後記得改 `sw.js` 入面 `CACHE_NAME` 版本號。

## 測試
```
node tests/pitch.test.mjs    # 合成哼歌 → 轉譜準確度
node tests/export.test.mjs   # ABC / 五線譜輸出
node tests/metronome.test.mjs  # 節拍聲／震動漏入咪，略過後轉譜係咪仲準
```

## 檔案
| 檔案 | 作用 |
|---|---|
| `js/app.js` | 介面、路由、錄音流程、編輯畫面 |
| `js/pitch.js` | 音高偵測、分音符、量化、估調（純函數） |
| `js/recorder.js` / `recorder-worklet.js` | 麥克風 PCM 錄音 |
| `js/notation.js` | 五線譜 SVG |
| `js/pianoroll.js` | 鋼琴捲簾編輯器 |
| `js/synth.js` | 合成樂器、播放器、WAV |
| `js/export.js` | MIDI、ABC、AI 簡報、備份 |
| `js/db.js` | IndexedDB |
| `js/mascot.js` | 右下角浮動八爪魚同說話框 |
| `murmur.txt` | 八爪魚對白：一行一句，用 [全部]／[首頁]／[歌曲]／[編輯] 分組，改完 push 就生效 |
| `js/pwa.js` | 安裝 App 掣／橫額、service worker、新版提示 |
