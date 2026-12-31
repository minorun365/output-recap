// ページを開いたときの URL の末尾から分かること。1回だけ読み、URL から消す。
// #c=123456：別のブラウザから合言葉つきのリンクで来た
// #start：ほかの人の結果のページの「自分もまとめてみる」から来た（同意の一文は結果のページで見せてある）
function read(): { code?: string; start: boolean } {
  const code = /^#c=(\d{6})$/.exec(location.hash)?.[1];
  const start = location.hash === '#start';
  if (code || start) history.replaceState(null, '', location.pathname);
  return { code, start };
}
export const arrival = read();
