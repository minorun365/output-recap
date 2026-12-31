// 結果のページの見た目
export const CSS = `
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
body {
  font-family: -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif;
  color: #1c2b34;
  background: #0369a1;
  font-feature-settings: "palt" 1;
  -webkit-text-size-adjust: 100%;
}
#page {
  min-height: 100dvh;
  background: #f4fafc;
  display: flex;
  flex-direction: column;
}
.top {
  padding: calc(12px + env(safe-area-inset-top)) 20px 14px;
  background:
    linear-gradient(180deg, #0369a1 0%, rgba(3, 105, 161, 0) 100%),
    linear-gradient(115deg, #0369a1, #0891b2 55%, #22d3ee);
  color: #fff;
}
.top a {
  display: block;
  min-height: 30px;
  line-height: 30px;
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.01em;
  color: #fff;
  text-decoration: none;
}
main {
  flex: 1;
  padding: 24px 20px calc(28px + env(safe-area-inset-bottom));
}
h1 {
  font-size: 22px;
  line-height: 1.4;
  font-weight: 800;
}
h1 span {
  display: block;
  font-size: 15px;
  font-weight: 700;
  color: #5b6b75;
}
img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 1200/630;
  border-radius: 12px;
  border: 1px solid #dbe8ee;
  margin-top: 16px;
  background: #fff;
}
.say {
  display: flex;
  gap: 26px;
  align-items: center;
  margin-top: 24px;
}
.say img {
  width: 84px;
  aspect-ratio: 3/4;
  margin: 0;
  border: 0;
  border-radius: 0;
  background: none;
  flex: none;
}
.say p {
  position: relative;
  flex: 1;
  min-width: 0;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.7;
  padding: 16px 20px;
  border-radius: 22px;
  background: #cfeef7;
  overflow-wrap: anywhere;
}
.say p::before {
  content: "";
  position: absolute;
  left: -21px;
  top: 24px;
  width: 24px;
  height: 28px;
  background: #cfeef7;
  clip-path: polygon(100% 0, 0 45%, 100% 100%);
}
.me {
  margin-top: 28px;
  padding: 24px 20px;
  border-radius: 16px;
  background: #fff;
  border: 1px solid #dbe8ee;
}
.me h2 {
  font-size: 18px;
  line-height: 1.45;
  font-weight: 800;
}
.me p {
  font-size: 15px;
  color: #5b6b75;
  margin-top: 8px;
  line-height: 1.7;
}
.me a.btn {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 54px;
  margin-top: 18px;
  border-radius: 14px;
  background: #0891b2;
  color: #fff;
  font-size: 17px;
  font-weight: 800;
  text-decoration: none;
}
.me small {
  display: block;
  margin-top: 12px;
  font-size: 12px;
  line-height: 1.6;
  color: #5b6b75;
  text-align: center;
}
.me small a {
  color: #0779a0;
}
@media (min-width: 700px) {
  body {
    background: linear-gradient(140deg, #dff1fb 0%, #f4fafc 45%, #d5f5fa 100%) fixed;
    padding: 36px 0;
  }
  #page {
    width: 640px;
    min-height: 0;
    margin: 0 auto;
    border-radius: 28px;
    overflow: hidden;
    box-shadow:
      0 30px 70px rgba(3, 105, 161, 0.2),
      0 2px 8px rgba(3, 105, 161, 0.08);
  }
  .top {
    padding: 24px 44px 20px;
  }
  .top a {
    font-size: 19px;
  }
  main {
    padding: 32px 44px 44px;
  }
  h1 {
    font-size: 26px;
  }
  .me {
    padding: 28px 28px;
  }
}
`;
