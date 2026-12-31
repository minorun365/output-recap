// API の呼び出し。CloudFront が関数 URL へ署名して渡すため、POST には本文の SHA-256 をヘッダーで添える。
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly wait = 0,
  ) {
    super(message);
  }
}
async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** connpass の順番待ち（queue）のときは、言われた秒数をおいて送り直す。約3分であきらめる */
export async function postQueued<T>(path: string, body: unknown): Promise<T> {
  const until = Date.now() + 180_000;
  for (;;) {
    try {
      return await post<T>(path, body);
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'queue' || Date.now() > until) throw e;
      await new Promise((r) => setTimeout(r, Math.min(30, Math.max(3, e.wait)) * 1000));
    }
  }
}
export async function post<T>(path: string, body: unknown): Promise<T> {
  const text = JSON.stringify(body);
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-amz-content-sha256': await sha256(text) },
      body: text,
    });
  } catch {
    throw new ApiError('network', '通信できませんでした。電波の良い所でもう一度お試しください。', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new ApiError(
      data.error ?? 'error',
      data.message ?? 'うまく処理できませんでした。少し待ってからもう一度お試しください。',
      res.status,
      Number(data.wait) || 0,
    );
  return data as T;
}
