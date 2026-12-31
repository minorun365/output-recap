const JST_OFFSET_MS = 9 * 3600_000;
/** 日本時間の年月日と時刻を、ISO 8601 の並びの文字列にする（末尾の Z は付くが、中身は日本時間） */
export const jstIso = (ms = Date.now()) => new Date(ms + JST_OFFSET_MS).toISOString();
/** 日本時間の YYYY-MM-DD */
export const jstDate = (ms = Date.now()) => jstIso(ms).slice(0, 10);
