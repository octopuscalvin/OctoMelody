// 右下角浮動八爪魚（設計 A：泡泡糖說話框）
// 做法同 OctoDTX 嘅 octo-mascot 一樣：浮下浮下、間中眨眼、每句講 5 秒收埋 2 秒，撳佢即刻講另一句。
// 講嘢嗰陣耳筒會飄出音符。對白跟住而家喺邊一頁轉。

const IMG_OPEN = 'img/octo_open.webp';
const IMG_CLOSED = 'img/octo_closed.webp';
const SHOW = 5000, REST = 2000;

export const MASCOT_LINES = {
  home: [
    '諗到旋律？即刻撳紅色掣哼低佢！',
    '用「啦啦啦」或者「嗒嗒嗒」哼，會準過閉口哼。',
    '開節拍器揀震動，揸住部機錄，震動聲會細好多。',
    '華爾茲？錄音前揀 3/4 拍就得。',
    '間中「匯出全部備份」，換機都唔怕。',
    '我戴住耳筒，你哼走音我都聽到㗎 🎧',
  ],
  song: [
    '一首歌可以放幾段旋律，用 ▲▼ 排次序。',
    '撳「AI 簡報」，貼去 ChatGPT 或者 Claude 幫你作埋成首歌。',
    '成首歌可以一次過匯出 MIDI。',
    '喺呢頁撳紅色掣，錄低嘅旋律會直接放入呢首歌。',
  ],
  clip: [
    '音唔啱？揀咗粒音再撳 ▲▼ 推上推落。',
    '第一小節空咗？撳「刪走開頭空白小節」就得。',
    '開「疊原聲」，對住你把聲改最準。',
    '開「循環」，可以重複聽同一段。',
    '錄完記得匯出 MIDI，掉俾 AI 幫你作埋成首歌。',
    '拍子揀錯咗？喺上面改 3/4 或者 4/4。',
  ],
};

const CSS = `
#octo{position:fixed;right:max(8px,var(--safe-r,0px));bottom:calc(104px + var(--safe-b,0px));left:8px;height:110px;z-index:40;pointer-events:none}
#octo.low{bottom:calc(12px + var(--safe-b,0px))}
#octo[hidden]{display:none}
#octo .body{position:absolute;right:0;bottom:0;width:118px;height:110px;cursor:pointer;pointer-events:auto;border:0;padding:0;background:none;
  animation:octoFloat 3.2s ease-in-out infinite;-webkit-tap-highlight-color:transparent}
#octo .body:focus-visible{outline:2px dashed var(--accent2);outline-offset:4px;border-radius:50%}
#octo .body img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 6px 8px rgba(0,0,0,.4))}
#octo .body img.shut{visibility:hidden}
#octo.blink .body img.shut{visibility:visible}
#octo.blink .body img.wide{visibility:hidden}
#octo .body:active{animation-play-state:paused;transform:scale(.94)}
@keyframes octoFloat{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-10px) rotate(2deg)}}
#octo .notes{position:absolute;right:10px;bottom:92px;width:96px;height:80px;pointer-events:none}
#octo .notes span{position:absolute;bottom:0;font-size:16px;opacity:0}
#octo.talk .notes span{animation:octoRise 2.2s ease-out infinite}
#octo .notes span:nth-child(1){left:6px;color:#ffd166}
#octo .notes span:nth-child(2){left:44px;color:#8b7bff;animation-delay:.7s}
#octo .notes span:nth-child(3){left:76px;color:#4fd1a5;animation-delay:1.4s}
@keyframes octoRise{0%{opacity:0;transform:translateY(0) rotate(-10deg)}20%{opacity:1}100%{opacity:0;transform:translateY(-46px) rotate(14deg)}}
#octo .say{position:absolute;right:124px;bottom:46px;box-sizing:border-box;width:max-content;max-width:min(300px,calc(100% - 128px));min-width:110px;
  padding:10px 13px;border-radius:18px 18px 6px 18px;background:linear-gradient(135deg,#8b7bff,#ff6b8b);color:#fff;
  font:600 13.5px/1.5 system-ui,-apple-system,"Microsoft JhengHei","PingFang HK",sans-serif;box-shadow:0 8px 20px rgba(139,123,255,.35);
  text-align:left;overflow-wrap:anywhere;opacity:0;transform:translateY(6px) scale(.96);transform-origin:right bottom;transition:opacity .25s,transform .25s;pointer-events:none}
#octo .say::after{content:"";position:absolute;right:-7px;bottom:10px;width:14px;height:14px;background:#ff6b8b;transform:rotate(45deg);border-radius:2px}
#octo .say .hd{display:block;font-size:10.5px;letter-spacing:1px;opacity:.85;margin-bottom:2px}
#octo.talk .say{opacity:1;transform:none}
@media (prefers-reduced-motion:reduce){#octo .body{animation:none}#octo.talk .notes span{animation:none}}
@media (max-width:600px){#octo{height:80px}#octo .body{width:86px;height:80px}#octo .say{right:92px;bottom:30px;max-width:calc(100% - 96px)}#octo .notes{bottom:66px;width:74px}}`;

let box, txt, lines = MASCOT_LINES.home, last = -1, timer = 0, typing = 0;

function pick() {
  let i = Math.floor(Math.random() * lines.length);
  if (lines.length > 1) while (i === last) i = Math.floor(Math.random() * lines.length);
  last = i;
  return lines[i];
}

export function say(text) {
  if (!box || box.hidden) return;
  clearTimeout(timer); clearInterval(typing);
  const s = [...(typeof text === 'string' ? text : pick())];
  let n = 0;
  txt.textContent = '';
  box.classList.add('talk');
  typing = setInterval(() => { txt.textContent = s.slice(0, ++n).join(''); if (n >= s.length) clearInterval(typing); }, 35);
  timer = setTimeout(() => { box.classList.remove('talk'); timer = setTimeout(say, REST); }, SHOW);
}

// 轉頁時換對白；clip 頁冇錄音掣，八爪魚可以擺低啲
export function setMascotPage(page) {
  if (!box) return;
  const next = MASCOT_LINES[page] || MASCOT_LINES.home;
  box.classList.toggle('low', page === 'clip');
  if (next !== lines) { lines = next; last = -1; }
}

export function initMascot() {
  if (box) return;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  box = document.createElement('div'); box.id = 'octo';
  box.innerHTML = '<div class="say" aria-live="polite"><span class="hd">♪ OCTO 話你知</span><span class="txt"></span></div>' +
    '<div class="notes" aria-hidden="true"><span>♪</span><span>♫</span><span>♪</span></div>' +
    `<button class="body" type="button" aria-label="八爪魚：撳一下講另一句"><img class="wide" alt="" src="${IMG_OPEN}"><img class="shut" alt="" src="${IMG_CLOSED}"></button>`;
  document.body.appendChild(box);
  txt = box.querySelector('.txt');
  box.querySelector('.body').onclick = () => say();
  const blink = () => {
    box.classList.add('blink');
    setTimeout(() => box.classList.remove('blink'), 140);
    if (Math.random() < 0.25) setTimeout(() => { box.classList.add('blink'); setTimeout(() => box.classList.remove('blink'), 120); }, 280);
    setTimeout(blink, 2200 + Math.random() * 4000);
  };
  setTimeout(say, 1500); setTimeout(blink, 2500);
}
