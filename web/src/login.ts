// Google ログインの行き帰り。ログインした状態は持たず、続きを預ける・引くたびに Google を通す。
import { post } from './api';

const KEY = 'matome-taro:login';
export type Mode = 'save' | 'load';
/** アプリの中のブラウザ（X・LINE など）は Google がログインを断るので、ボタンを出さない */
export const inApp = /Twitter|FBAN|FBAV|Instagram|Line\//i.test(navigator.userAgent);
/** Xなどのアプリ内ブラウザは Google が拒否するので、そこではボタンを出さない（2026-12-20 に保存と読み出しを本番で確認） */
export const googleOn = !inApp;

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const redirect = () => `${location.origin}/`;

export async function startGoogle(mode: Mode) {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const { url } = await post<{ url: string }>('/api/login/url', { challenge, state, redirect: redirect() });
  sessionStorage.setItem(KEY, JSON.stringify({ verifier, state, mode }));
  location.href = url;
}

export type Back = { mode: Mode; code: string; verifier: string; redirect: string } | { mode?: Mode; failed: true };
/** Google から戻ってきたときの引換券。ページを開いたときに1回だけ読み、URL から消す */
function read(): Back | undefined {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return undefined;
  let saved: { verifier: string; state: string; mode: Mode } | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); sessionStorage.removeItem(KEY); } catch { /* 下で失敗にする */ }
  history.replaceState(null, '', location.pathname);
  const code = q.get('code');
  if (!saved || !code || q.get('state') !== saved.state) return { mode: saved?.mode, failed: true };
  return { mode: saved.mode, code, verifier: saved.verifier, redirect: redirect() };
}
export const back = read();

export const GOOGLE_MARK = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.2 5.6c4.200-3.900 7.100-9.600 7.100-17.100z"/><path fill="#FBBC05" d="M10.500 28.600A14.500 14.500 0 0 1 9.700 24c0-1.600.3-3.200.800-4.600l-7.900-6.200A24 24 0 0 0 0 24c0 3.900.9 7.500 2.600 10.800l7.900-6.200z"/><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.200-5.600c-2.100 1.400-4.900 2.300-8.700 2.300-6.300 0-11.600-4.200-13.500-9.900l-7.900 6.200C6.500 42.600 14.600 48 24 48z"/></svg>';
