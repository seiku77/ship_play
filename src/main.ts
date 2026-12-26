import { App } from './app';
import { attachPC } from './ui/pc';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const base = import.meta.env.BASE_URL;

async function main(): Promise<void> {
  const app = new App($('view'), base);
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(window, { app });
  const bar = $('bar');
  await app.load((f) => { bar.style.width = `${Math.round(f * 100)}%`; });
  bar.parentElement!.hidden = true;
  attachPC(app);
  app.start();

  const vr = $<HTMLButtonElement>('vr');
  const pc = $<HTMLButtonElement>('pc');
  const msg = $('msg');
  pc.disabled = false;
  const ok = (await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false)) ?? false;
  vr.disabled = !ok;
  msg.textContent = ok
    ? 'コントローラーでも素手でも操作できます。'
    : 'この端末ではVRを開始できません。Quest 3 / 3S のブラウザで開くとVRで遊べます。';
  const enter = async (xr: boolean) => {
    void app.audio.start();
    try {
      if (xr) await app.enterXR();
      $('title').hidden = true;
      $('help').hidden = xr;
    } catch (e) {
      msg.textContent = `VRを開始できませんでした（${e instanceof Error ? e.message : e}）`;
    }
  };
  vr.onclick = () => void enter(true);
  pc.onclick = () => void enter(false);
  app.renderer.xr.addEventListener('sessionend', () => { $('title').hidden = false; });
}

main().catch((e) => {
  console.error(e);
  $('msg').textContent = `読み込みに失敗しました。再読み込みしてください（${e instanceof Error ? e.message : e}）`;
});
