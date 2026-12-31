// 監視ダッシュボードの見た目
export const CSS = `
* {
  box-sizing: border-box;
}
body {
  --ink: #0b0d0e;
  --sub: #5f686c;
  --hair: rgba(11, 13, 14, 0.1);
  --soft: #f1f3f4;
  --bar: #d9dfe2;
  --now: #1492b8;
  --red: #c8322b;
  margin: 0;
  background: #fff;
  color: var(--ink);
  font:
    16px/1.6 -apple-system,
    BlinkMacSystemFont,
    "Hiragino Sans",
    "Noto Sans JP",
    sans-serif;
  font-variant-numeric: tabular-nums;
  -webkit-text-size-adjust: 100%;
}
.wrap {
  max-width: 1200px;
  margin: 0 auto;
  padding: 40px 32px 80px;
}
a {
  color: inherit;
}
h1,
h2 {
  margin: 0;
  font-weight: 600;
}
h1 {
  font-size: 32px;
  line-height: 1.3;
}
h2 {
  font-size: 20px;
  margin-bottom: 16px;
}
summary {
  cursor: pointer;
  list-style: none;
}
summary::-webkit-details-marker {
  display: none;
}
summary:focus-visible,
a:focus-visible {
  outline: 2px solid var(--now);
  outline-offset: 2px;
  border-radius: 8px;
}
.chev::after {
  content: "";
  flex: none;
  display: inline-block;
  width: 7px;
  height: 7px;
  margin: 0 4px 3px 12px;
  border-right: 1.6px solid var(--sub);
  border-bottom: 1.6px solid var(--sub);
  transform: rotate(45deg);
}
details[open] > .chev::after {
  margin-bottom: -2px;
  transform: rotate(-135deg);
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 24px;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 24px;
  margin-bottom: 40px;
}
.seg {
  display: flex;
  background: var(--soft);
  border-radius: 12px;
  padding: 4px;
}
.seg a {
  padding: 6px 16px;
  border-radius: 8px;
  font-size: 15px;
  font-weight: 500;
  color: var(--sub);
  text-decoration: none;
  white-space: nowrap;
}
.seg a.on {
  background: #fff;
  color: var(--ink);
  font-weight: 600;
}
.nav {
  display: flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
}
.nav a,
.nav i {
  width: 40px;
  font-style: normal;
  font-weight: 400;
  font-size: 22px;
  line-height: 40px;
  text-align: center;
  text-decoration: none;
  color: var(--sub);
  border-radius: 8px;
}
.nav i {
  opacity: 0.3;
}
.nav a:hover {
  background: var(--soft);
}
.menu {
  position: relative;
}
.bar .menu {
  margin-left: auto;
}
.menu summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px 9px 16px;
  border-radius: 12px;
  font-size: 15px;
  white-space: nowrap;
}
.bar .menu summary {
  background: var(--soft);
}
.top .menu summary {
  color: var(--sub);
  padding-right: 8px;
  margin-right: -8px;
}
.menu div {
  position: absolute;
  z-index: 5;
  right: 0;
  top: calc(100% + 6px);
  min-width: 100%;
  padding: 6px;
  background: #fff;
  border-radius: 12px;
  box-shadow:
    0 0 0 1px var(--hair),
    0 8px 24px rgba(11, 13, 14, 0.12);
}
.menu div > * {
  display: block;
  padding: 9px 14px;
  border-radius: 8px;
  font-size: 15px;
  text-decoration: none;
  white-space: nowrap;
}
.menu div > span {
  color: var(--sub);
}
.menu a:hover,
.menu a.on {
  background: var(--soft);
}
.menu a.on {
  font-weight: 600;
}
.nums {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 32px;
  margin-bottom: 56px;
}
.n span {
  display: block;
  color: var(--sub);
  font-size: 15px;
}
.n strong {
  font-size: 40px;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
}
.n small {
  font-size: 17px;
  font-weight: 500;
  margin-left: 3px;
}
section {
  margin-bottom: 56px;
}
.g2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 64px;
}
.plot {
  display: flex;
  align-items: flex-end;
  height: 200px;
  gap: 6px;
}
.plot.many {
  gap: 2px;
}
.c {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
}
.c i {
  width: 100%;
  background: var(--bar);
  border-radius: 4px 4px 0 0;
}
.c.now i {
  background: var(--now);
}
.c em {
  font-style: normal;
  font-weight: 600;
  font-size: 15px;
  white-space: nowrap;
}
.ax {
  position: relative;
  height: 24px;
  margin-top: 6px;
  color: var(--sub);
  font-size: 14px;
}
.ax span {
  position: absolute;
  transform: translateX(-50%);
  white-space: nowrap;
}
.b {
  display: grid;
  grid-template-columns: 9em 1fr 3.5em;
  gap: 16px;
  align-items: center;
  padding: 7px 0;
}
.b u {
  display: block;
  height: 10px;
  border-radius: 5px;
  background: var(--bar);
}
.b b {
  text-align: right;
  font-weight: 500;
}
.tw {
  max-width: 860px;
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  font-weight: 400;
  font-size: 15px;
  color: var(--sub);
}
th,
td {
  padding: 9px 0 9px 16px;
  text-align: right;
  white-space: nowrap;
}
th:first-child,
td:first-child {
  padding-left: 0;
  text-align: left;
}
tr.sum td {
  font-weight: 600;
  border-top: 1px solid var(--hair);
}
.ng {
  color: var(--red);
}
.folds {
  border-top: 1px solid var(--hair);
}
.fold {
  border-bottom: 1px solid var(--hair);
}
.fold > summary {
  display: flex;
  align-items: center;
  padding: 16px 0;
}
.fold b {
  font-weight: 600;
}
.fold summary span {
  margin-left: auto;
  padding-left: 16px;
  color: var(--sub);
  text-align: right;
}
.fold > div {
  max-width: 720px;
  padding: 0 0 24px;
}
.note {
  color: var(--sub);
  font-size: 14px;
  margin: 12px 0 0;
}
.empty {
  color: var(--sub);
  margin: 0;
}
.btn {
  display: inline-block;
  background: var(--ink);
  color: #fff;
  border-radius: 12px;
  padding: 10px 20px;
  text-decoration: none;
  font-weight: 600;
}
@media (max-width: 700px) {
  .wrap {
    padding: 20px 18px 48px;
  }
  h1 {
    font-size: 24px;
  }
  .top {
    margin-bottom: 16px;
    gap: 12px;
  }
  .bar {
    margin-bottom: 28px;
  }
  .seg,
  .nav,
  .bar .menu {
    width: 100%;
  }
  .seg a {
    flex: 1;
    text-align: center;
    padding: 6px 4px;
  }
  .nav {
    justify-content: space-between;
  }
  .nums {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px 16px;
    margin-bottom: 40px;
  }
  .n strong {
    font-size: 32px;
  }
  .g2 {
    grid-template-columns: minmax(0, 1fr);
  }
  section {
    margin-bottom: 40px;
  }
  .plot {
    height: 150px;
    gap: 3px;
  }
  .plot.many {
    gap: 1px;
  }
  .c em {
    font-size: 12px;
  }
  .ax {
    font-size: 12px;
  }
  th,
  td {
    padding-left: 10px;
  }
  .fold > summary {
    flex-wrap: wrap;
    position: relative;
    padding-right: 28px;
  }
  .fold summary span {
    width: 100%;
    margin: 0;
    padding: 0;
    text-align: left;
    font-size: 15px;
  }
  .fold > summary::after {
    position: absolute;
    right: 2px;
    top: 26px;
  }
}
`;
