// 監視ダッシュボードの返事の形
import { APP_NAME } from '../../../shared.js';
import type { Reply } from '../http.js';
import { message, shell } from './ui.js';

export const BASE = `${process.env.SITE_URL ?? ''}/admin/`;

export const page = (body: string, status = 200): Reply => ({
  statusCode: status,
  headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  body,
});

/** 文とボタン1つだけの画面 */
export const notice = (status: number, text: string, href: string, button: string) =>
  page(shell(APP_NAME, message(text, href, button)), status);
