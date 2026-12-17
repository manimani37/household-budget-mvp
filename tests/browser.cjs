// Run with Playwright and an installed Chrome. Always uses a new temporary browser context.
const { chromium } = require(
  process.env.PLAYWRIGHT_PATH || "../work/tools/node_modules/playwright",
);
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ja-JP",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  p.setDefaultTimeout(4000);
  const url = process.env.TEST_URL || "http://127.0.0.1:3186";
  const btn = (name, root = p) =>
    root.getByRole("button", { name, exact: true }).first();
  const click = async (name) => btn(name).click();
  const nav = async (name) => btn(name, p.locator("nav")).click();
  const fill = (name, v) => p.getByLabel(name, { exact: true }).first().fill(v);
  const data = () =>
    p.evaluate(() =>
      JSON.parse(localStorage.getItem("manual-household-mvp:v2")),
    );
  const shot = async (s) => p.screenshot({ path: "work/" + s + ".png" });
  async function width() {
    const overflow = await p.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll("dialog,.sheet,main,nav,section"),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [x.tagName, x.className, x.scrollWidth, x.clientWidth]),
    );
    assert.deepEqual(overflow, []);
  }
  const dismiss = async () => {
    if (await btn("通知を閉じる").isVisible()) await click("通知を閉じる");
  };
  try {
    await p.goto(url, { waitUntil: "networkidle", timeout: 40000 });
    await width();
    await shot("mobile");
    await nav("登録");
    await click("支出登録");
    await click("商品を追加");
    await fill("店舗名", "スーパーA");
    await fill("商品名", "豚ひき肉");
    await fill("商品金額（円・合計）", "880");
    await fill("1点の内容量", "800");
    await p.getByLabel("単位", { exact: true }).selectOption("g");
    await width();
    await shot("buy");
    await btn("購入を確定").evaluate((b) => {
      b.click();
      b.click();
    });
    await p.locator("dialog").waitFor({ state: "hidden" });
    let d = await data();
    assert.equal(d.transactions.length, 1);
    assert.equal(d.transactions[0].amount, 880);
    assert.equal(d.ingredients.length, 1);
    assert.equal(d.ingredients[0].quantity, "800");
    await nav("家計簿");
    assert.match(await p.locator("main").innerText(), /880/);
    await nav("冷蔵庫");
    assert.match(await p.locator("main").innerText(), /800g/);
    console.log("購入・二重クリック・支出・在庫 OK");
    await nav("登録");
    await click("レシピ追加");
    await p.getByText("文章から材料を取り込む").click();
    await fill("レシピの文章", "餃子 2人前\n豚ひき肉 300g");
    await click("分量を読み取る");
    await width();
    await click("レシピを保存");
    d = await data();
    assert.equal(d.userRecipes.length, 1);
    assert.equal(d.ingredients[0].quantity, "800");
    await nav("レシピ帳");
    await click("マイレシピ");
    await p.getByText("餃子", { exact: true }).first().click();
    await click("料理モード");
    await fill("人数に合わせて分量を調整", "4");
    assert.match(await p.locator("dialog").innerText(), /600g/);
    await fill("人数に合わせて分量を調整", "2");
    await btn("作った！", p.locator("dialog")).click();
    await width();
    assert.match(await p.locator("dialog").innerText(), /500g/);
    assert.match(await p.locator("dialog").innerText(), /330/);
    await shot("cook");
    await btn("調理を確定").evaluate((b) => {
      b.click();
      b.click();
    });
    await p.locator("dialog").waitFor({ state: "hidden" });
    await p.reload({ waitUntil: "networkidle" });
    d = await data();
    assert.equal(d.ingredients[0].quantity, "500");
    assert.equal(d.cookedDishes.length, 1);
    assert.equal(d.cookedDishes[0].totalCost, 330);
    assert.equal(d.transactions.length, 1);
    assert.equal(d.transactions[0].amount, 880);
    await nav("レシピ帳");
    await click("調理履歴");
    await p.locator("summary").first().click();
    p.once("dialog", (d) => d.accept());
    await click("調理を取り消す");
    d = await data();
    assert.equal(d.ingredients[0].quantity, "800");
    assert.equal(d.cookedDishes.length, 0);
    console.log("レシピ・料理モード・調理・再読込・取消 OK");
    await nav("冷蔵庫");
    await p.locator(".lot").click();
    await p.getByText("小分けにする").click();
    await click("200gずつ分ける");
    assert.equal((await data()).ingredients.length, 4);
    await click("元に戻す");
    assert.equal((await data()).ingredients.length, 1);
    await nav("家計簿");
    await click("月次レポート");
    await width();
    await shot("report");
    await click("カレンダー");
    await width();
    await click("固定費");
    await click("追加");
    await fill("名称", "家賃");
    await fill("金額（円）", "30000");
    await click("保存する");
    await p.reload({ waitUntil: "networkidle" });
    assert.equal((await data()).transactions.length, 2);
    await click("設定");
    await p.getByLabel("画面のテーマ").selectOption("dark");
    await dismiss();
    await nav("ホーム");
    await shot("dark");
    await p.setViewportSize({ width: 320, height: 640 });
    for (const n of ["ホーム", "家計簿", "冷蔵庫", "レシピ帳"]) {
      await nav(n);
      await width();
    }
    await p.setViewportSize({ width: 1280, height: 860 });
    await click("設定");
    await p.getByLabel("画面のテーマ").selectOption("light");
    await nav("ホーム");
    await width();
    await shot("desktop");
    console.log("小分け・固定費・320/390/1280px OK");
    const legacy = JSON.stringify({
      schemaVersion: 1,
      transactions: [],
      ingredients: [
        { id: "old", name: "玉ねぎ", quantity: "1/4", unit: "玉", price: 198 },
      ],
    });
    await p.evaluate((old) => {
      localStorage.removeItem("manual-household-mvp:v2");
      localStorage.setItem("manual-household-mvp:v1", old);
    }, legacy);
    await p.reload({ waitUntil: "networkidle" });
    assert.equal((await data()).ingredients[0].original, 0.25);
    assert.equal(
      await p.evaluate(() => localStorage.getItem("manual-household-mvp:v1")),
      legacy,
    );
    await nav("冷蔵庫");
    assert.match(await p.locator("main").innerText(), /0.25玉/);
    console.log("旧データ保護と移行 OK");
    await p.setViewportSize({ width: 375, height: 812 });
    await nav("登録");
    await click("レシート撮影");
    await p.getByText("レシートの文字を確認・貼り付け").click();
    await fill(
      "レシートの文字",
      "スーパーB\n豚ひき肉 400g×2 880円\n卵 10個 258円\n洗剤 500円\n値引 -38\n外税 20\n合計 1,620円",
    );
    await click("明細に反映");
    await width();
    await click("購入を確定");
    await dismiss();
    d = await data();
    assert.equal(d.transactions.length, 1);
    assert.equal(d.transactions[0].amount, 1620);
    assert.equal(d.ingredients.length, 3);
    await nav("冷蔵庫");
    await click("価格比較");
    assert.match(await p.locator("main").innerText(), /110/);
    await nav("登録");
    await click("収入登録");
    await p.getByText("時給で計算").click();
    await fill("時給（円）", "1200");
    await fill("勤務時間", "3.5");
    await click("￥4,200 を入力");
    await click("収入を登録");
    assert.equal((await data()).transactions[0].amount, 4200);
    await dismiss();
    await nav("家計簿");
    await click("日別");
    await width();
    await click("週別");
    await width();
    await fill("記録を検索", "スーパーB");
    await p.locator(".record").first().click();
    await fill("メモ", "日用品あり");
    await click("変更を保存");
    await dismiss();
    assert.equal((await data()).transactions.length, 2);
    assert.equal((await data()).transactions[1].memo, "日用品あり");
    await click("設定");
    await click("カテゴリ予算・外食の基準額");
    await fill("外食1食の基準額（円）", "800");
    await fill("食費全体", "25000");
    await click("保存する");
    await dismiss();
    const json = p.waitForEvent("download");
    await click("JSONバックアップ");
    const download = await json;
    const file = await download.path();
    const saved = JSON.parse(require("node:fs").readFileSync(file, "utf8"));
    assert.deepEqual(saved, await data());
    const csv = p.waitForEvent("download");
    await click("収支・在庫・調理のCSV出力");
    assert.ok(
      require("node:fs")
        .readFileSync(await (await csv).path(), "utf8")
        .includes("日用品あり"),
    );
    await click("買い物リスト");
    await fill("食材名", "豚ひき肉");
    await fill("必要な総量", "900");
    await p.getByLabel("単位", { exact: true }).selectOption("g");
    await click("不足分を追加");
    await dismiss();
    await p.getByText("豚ひき肉 100g", { exact: true }).click();
    await dismiss();
    await click("チェックした商品を購入登録");
    assert.equal(
      await p.getByLabel("1点の内容量", { exact: true }).inputValue(),
      "100",
    );
    await fill("商品金額（円・合計）", "115");
    await click("購入を確定");
    assert.equal((await data()).transactions.length, 3);
    await click("設定");
    p.once("dialog", (d) => d.accept());
    await p
      .locator('input[accept*="json"]')
      .setInputFiles({
        name: "restore.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(saved)),
      });
    await p.getByText("復元しました", { exact: false }).first().waitFor();
    assert.deepEqual(saved, await data());
    await dismiss();
    await p
      .locator('input[accept*="json"]')
      .setInputFiles({
        name: "bad.json",
        mimeType: "application/json",
        buffer: Buffer.from("{}"),
      });
    await p.getByText(/復元できません/).waitFor();
    assert.deepEqual(saved, await data());
    await dismiss();
    await nav("レシピ帳");
    await click("楽天レシピからも探す");
    await p
      .getByText(/現在、外部の候補|分量はリンク先/)
      .first()
      .waitFor({ timeout: 18000 });
    await width();
    assert.deepEqual(errors, []);
    console.log(
      "レシート明細・非食品・単価比較・給与・明細変更・日週・予算・JSON復元・CSV・買い物・外部APIフォールバック OK",
    );
  } catch (e) {
    console.log(await p.locator("body").innerText(), errors);
    await shot("failure");
    throw e;
  } finally {
    await browser.close();
  }
})();
