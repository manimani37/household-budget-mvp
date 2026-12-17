const { chromium } = require(
  process.env.PLAYWRIGHT_PATH || "../work/tools/node_modules/playwright",
);
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.on("requestfailed", (q) =>
    console.log("failed", q.url().split("?")[0], q.failure()),
  );
  p.on("pageerror", (e) => console.log(e.message));
  p.on("console", (e) => {
    if (e.type() === "error") console.log(e.text().slice(0, 200));
  });
  try {
    await p.goto(process.env.TEST_URL || "http://127.0.0.1:3186", {
      waitUntil: "networkidle",
    });
    const png = await p.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 900;
      c.height = 440;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = "black";
      ctx.font = "44px Meiryo";
      [
        "スーパー青葉",
        "2026/12/10",
        "豚ひき肉 800g   880円",
        "卵 10個   258円",
        "合計   1138円",
      ].forEach((s, i) => ctx.fillText(s, 45, 72 + i * 75));
      return c.toDataURL("image/png").split(",")[1];
    });
    await p.getByRole("button", { name: "レシート撮影" }).first().click();
    await p
      .locator('input[type="file"]')
      .last()
      .setInputFiles({
        name: "test.png",
        mimeType: "image/png",
        buffer: Buffer.from(png, "base64"),
      });
    await p
      .getByText(/読み取り中/)
      .waitFor({ state: "hidden", timeout: 65000 });
    const text = await p.locator("textarea").inputValue();
    console.log("OCR", text);
    const values = (label) =>
      p
        .getByLabel(label, { exact: true })
        .evaluateAll((nodes) => nodes.map((n) => n.value));
    assert.deepEqual(await values("商品名"), ["豚ひき肉", "卵"]);
    assert.deepEqual(await values("商品金額（円・合計）"), ["880", "258"]);
    assert.deepEqual(await values("1点の内容量"), ["800", "10"]);
    assert.deepEqual(await values("支払合計（円・空欄なら明細合計）"), [
      "1138",
    ]);
    console.log("OCRから購入明細と合計へ反映 OK");
  } finally {
    await browser.close();
  }
})();
