import { useEffect, useState } from 'react';

/** The browser says once, and early, that ISL can be installed as an app. It is kept until somebody asks for it. */
let offer = null;
const waiting = new Set();
const set = (e) => { offer = e; waiting.forEach((fn) => fn(e)); };
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e); });
window.addEventListener('appinstalled', () => set(null));

/** @returns {(() => void)|null} what installs it, when this browser can */
export function useInstall() {
  const [now, setNow] = useState(offer);
  useEffect(() => { waiting.add(setNow); setNow(offer); return () => { waiting.delete(setNow); }; }, []);
  return now ? () => { set(null); now.prompt(); } : null;
}
