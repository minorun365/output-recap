// API の返事の形と、利用者へ理由を返すエラー。
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// 関数 URL の返事は、API Gateway の HTTP API（v2）と同じ形
export type Reply = APIGatewayProxyStructuredResultV2;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly wait?: number,
  ) {
    super(message);
  }
}
export const badInput = (message: string) => new HttpError(400, 'bad_input', message);
export const notFound = (message = '見つかりません。') => new HttpError(404, 'not_found', message);

export const json = (status: number, body: unknown): Reply => ({
  statusCode: status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  },
  body: JSON.stringify(body),
});

export const image = (png: Buffer, cache: string): Reply => ({
  statusCode: 200,
  headers: { 'content-type': 'image/png', 'cache-control': cache },
  body: png.toString('base64'),
  isBase64Encoded: true,
});

export const redirect = (location: string, cookies: string[] = []): Reply => ({
  statusCode: 302,
  headers: { location, 'cache-control': 'no-store' },
  cookies,
  body: '',
});
