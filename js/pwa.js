// 安裝成 App（PWA），做法參考 OctoNoval：
//  - Chrome／Edge／Android：截住 beforeinstallprompt，用自己嘅橫額同頂欄「📲 安裝」掣，一撳就彈出安裝
//  - iPhone／iPad Safari 冇安裝 API，只可以教用戶「分享 → 加入主畫面」
//  - 有新版本就提示重新載入

const DISMISS_KEY = 'octomelody.installDismissedAt';
const DISMISS_DAYS = 14;

const $ = s => document.querySelector(s);
let deferredPrompt = null;

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function recentlyDismissed() {
  let at = 0;
  try { at = parseInt(localStorage.getItem(DISMISS_KEY) || '0', 10); } catch (e) {}
  return at && Date.now() - at < DISMISS_DAYS * 864e5;
}
function rememberDismiss() { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {} }

const IOS_TEXT = 'iPhone／iPad 安裝：喺 Safari 撳「分享」⬆︎，再揀「加入主畫面」。';

export function canInstall() { return !!deferredPrompt || (isIOS() && !isStandalone()); }

// 俾頂欄掣同選單用：Android 直接彈安裝；iPhone 顯示教學
export function installApp() {
  if (deferredPrompt) promptInstall();
  else if (isStandalone()) showBanner('已經係用緊 App 版 ✓', false);
  else if (isIOS()) showBanner(IOS_TEXT, false);
  else showBanner('呢個瀏覽器而家未俾安裝。請用 Android 嘅 Chrome 或者 iPhone 嘅 Safari 開。', false);
}

export function initPWA({ toast } = {}) {
  const btn = $('#installBtn');
  const refresh = () => { btn.hidden = isStandalone() || !canInstall(); };
  document.documentElement.classList.toggle('standalone', isStandalone());

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); // 用自己嘅介面，唔用瀏覽器嗰條細提示
    deferredPrompt = e;
    refresh();
    if (!recentlyDismissed()) showBanner('裝 OctoMelody 做 App：全螢幕、有自己嘅圖示，冇網都用得。', true);
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null; refresh(); hideBanner();
    toast?.('已經裝好 App ✓');
  });

  btn.onclick = installApp;
  $('#ibDismiss').onclick = () => { rememberDismiss(); hideBanner(); };

  if (isIOS() && !isStandalone() && !recentlyDismissed()) setTimeout(() => showBanner(IOS_TEXT, false), 2500);
  refresh();
  registerServiceWorker();
}

async function promptInstall() {
  if (!deferredPrompt) return;
  hideBanner();
  deferredPrompt.prompt();
  try {
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome !== 'accepted') rememberDismiss();
  } catch (e) {}
  deferredPrompt = null;
  $('#installBtn').hidden = !canInstall();
}

function showBanner(text, actionLabel, action = promptInstall) {
  const el = $('#installBanner');
  const yes = $('#ibInstall');
  $('#ibText').textContent = text;
  yes.hidden = !actionLabel;
  yes.textContent = typeof actionLabel === 'string' ? actionLabel : '安裝';
  yes.onclick = action;
  $('#ibDismiss').textContent = actionLabel ? '遲啲先' : '知道';
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('show'));
}
function hideBanner() {
  const el = $('#installBanner');
  el.classList.remove('show');
  setTimeout(() => { el.hidden = true; }, 250);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      // App 開住期間出咗新版 → 提示重新載入
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) {
            showBanner('OctoMelody 有新版本。', '重新載入', () => location.reload());
          }
        });
      });
      // 由背景返嚟就檢查有冇新版
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    } catch (e) { console.warn('SW', e); }
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
