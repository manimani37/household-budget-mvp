const test = require("node:test"),
  assert = require("node:assert/strict");
const ts = require("typescript"),
  fs = require("node:fs"),
  path = require("node:path");
require.extensions[".ts"] = (mod, file) => {
  const src = fs
    .readFileSync(file, "utf8")
    .replaceAll('"@/', '"' + path.resolve("src").replaceAll("\\", "/") + "/");
  mod._compile(
    ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    file,
  );
};
const {
  decode,
  emptyHouseholdData: empty,
  LocalStorageHouseholdRepository: Repository,
  STORAGE_KEY,
  OLD_KEY,
  csv,
} = require("../src/lib/repository.ts");
test("V1 保持・再読込・破損・容量不足・別タブ", () => {
  const old = JSON.stringify({
    schemaVersion: 1,
    ingredients: [
      { id: "a", name: "肉", unit: "g", quantity: "500", price: 880 },
    ],
    transactions: [],
    cookedDishes: [
      {
        id: "c",
        ingredients: [
          {
            ingredientId: "a",
            stockUnit: "g",
            stockQuantityBefore: 800,
            stockQuantityAfter: 500,
            costAmount: null,
          },
        ],
      },
    ],
  });
  const map = new Map([[OLD_KEY, old]]);
  global.window = {
    localStorage: {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => map.set(k, v),
    },
  };
  const repo = new Repository();
  const d = repo.load();
  assert.equal(d.ingredients[0].original, 800);
  assert.equal(d.cookedDishes[0].ingredients[0].costAmount, null);
  repo.save(d);
  assert.equal(map.get(OLD_KEY), old);
  assert.deepEqual(new Repository().load(), JSON.parse(JSON.stringify(d)));
  window.localStorage.setItem = () => {
    throw Error("容量");
  };
  assert.throws(() => repo.save(empty), /容量/);
  map.set(STORAGE_KEY, "{");
  assert.throws(() => repo.load());
  assert.throws(() => repo.save(d));
  assert.throws(() => decode("{}"));
  assert.throws(() => decode('{"schemaVersion":4}'));
  assert.ok(csv(d).includes("肉"));
});

const {
  plan,
  cook,
  cancelDish,
  split,
  consume,
} = require("../src/lib/cooking.ts");
const { quantity, cost } = require("../src/lib/units.ts");
const {
  purchase,
  blankLine,
  parseRecipe,
  parseReceipt,
} = require("../src/lib/purchase.ts");
const { matchIngredients } = require("../src/lib/ingredients.ts");
const line = {
  ...blankLine(),
  name: "豚ひき肉",
  count: "2",
  amount: "400",
  unit: "g",
  price: "880",
};
const tx = {
  type: "expense",
  category: "自炊用食材",
  store: "A",
  date: "2025-01-01",
  memo: "",
  amount: 880,
  id: "1",
  items: [line],
};
const meal = {
  id: "dish",
  name: "餃子",
  servings: 2,
  cookedDate: "2025-02-01",
  materials: [{ name: line.name, amount: "300", unit: "g" }],
};
const d = purchase(empty, tx);
test("購入880円→800g→レシピ→調理330円→残り500g・550円→取消800g", () => {
  assert.equal(d.transactions[0].amount, 880);
  assert.equal(d.ingredients[0].quantity, "800");
  assert.equal(purchase(d, tx), d);
  const saved = {
    ...d,
    userRecipes: [parseRecipe("餃子 2人前\n豚ひき肉 300g")],
  };
  assert.equal(saved.ingredients[0].quantity, "800");
  const made = cook(saved, {
    ...meal,
    materials: saved.userRecipes[0].materials,
  });
  assert.equal(cook(made, meal), made);
  assert.equal(made.cookedDishes[0].totalCost, 330);
  assert.equal(made.cookedDishes[0].costPerServing, 165);
  assert.equal(made.ingredients[0].quantity, "500");
  assert.equal(cost(made.ingredients[0]), 550);
  assert.deepEqual(made.transactions, [tx]);
  assert.equal(cancelDish(made, "dish").ingredients[0].quantity, "800");
  const second = cook(made, { ...meal, id: "2" });
  assert.equal(second.cookedDishes[0].totalCost, 330);
  assert.equal(cancelDish(second, "dish").ingredients[0].quantity, "500");
  assert.equal(
    cook(
      made,
      { ...meal, materials: [{ ...meal.materials[0], amount: "200" }] },
      true,
    ).ingredients[0].quantity,
    "600",
  );
});
test("期限順で複数購入を換算、指定、期限切れ・不足・単位不一致を拒否", () => {
  const b = purchase(d, {
    ...tx,
    id: "2",
    date: "2025-01-08",
    items: [
      {
        ...line,
        id: "b",
        unit: "kg",
        count: "1",
        amount: "0.2",
        expiry: "2025-02-02",
        kind: "use_by",
        price: "200",
      },
    ],
  });
  const result = cook(b, meal);
  assert.deepEqual(
    result.ingredients.map((i) => i.quantity),
    ["0", "700"],
  );
  assert.equal(result.cookedDishes[0].totalCost, 310);
  assert.equal(
    cook(b, { ...meal, cookedDate: "2025-02-03" }).ingredients[0].quantity,
    "0.2",
  );
  assert.equal(
    cook(b, { ...meal, materials: [{ ...meal.materials[0], lot: line.id }] })
      .ingredients[0].quantity,
    "0.2",
  );
  assert.throws(() =>
    cook(d, { ...meal, materials: Array(3).fill(meal.materials[0]) }),
  );
  assert.equal(
    plan(d, [{ ...meal.materials[0], unit: "個" }]).rows[0].short,
    300,
  );
  assert.equal(
    plan(d, [{ ...meal.materials[0], amount: "1/4", unit: "kg" }]).total,
    275,
  );
});
test("分数、小分け冷凍、原価保存、表記ゆれ", () => {
  assert.equal(quantity("１／３"), 1 / 3);
  assert.equal(quantity("1/0"), 0);
  const portions = split(d.ingredients[0], 4, true);
  assert.ok(
    portions.every(
      (i) =>
        i.quantity === "200" &&
        i.storageLocation === "freezer" &&
        cost(i) === 220,
    ),
  );
  assert.equal(consume(portions[0], 100, true).discarded, 100);
  assert.ok(matchIngredients("たまねぎ", "玉ねぎ"));
  assert.ok(!matchIngredients("玉ねぎ", "ねぎ"));
  assert.ok(!matchIngredients("玉ねぎ", "長ねぎ"));
});
test("文章の解析とレシートの値引き、税、反復商品、期限未入力", () => {
  const r = parseRecipe(
    "餃子 2人前\n豚ひき肉 300g\nキャベツ 1/4玉\nニラ 1/2袋\n餃子の皮 25枚\n醤油 大さじ1\nごま油 小さじ2",
  );
  assert.deepEqual(
    r.materials.map((m) => m.amount),
    ["300", "1/4", "1/2", "25", "1", "2"],
  );
  assert.equal(r.servings, 2);
  const bill = parseReceipt(
    "スーパーA\n豚ひき肉 400g×2 880円\n牛乳 218円\n牛乳 218円\n値引 -50\n外税 100\n合計 1,366円",
  );
  assert.equal(bill.total, "1366");
  assert.equal(bill.discount, 50);
  assert.equal(bill.tax, 100);
  assert.equal(bill.items.length, 3);
  assert.equal(bill.items[0].count, "2");
  assert.equal(bill.items[1].amount, "");
  assert.equal(bill.items[1].expiry, "");
});

const { recommend, addShopping } = require("../src/lib/recipes.ts");
const {
  report,
  prices,
  reflect,
  summarize,
} = require("../src/lib/analysis.ts");
test("不足合算、再追加、実購入価格、月次分析、混在明細", () => {
  const req = [{ ...meal.materials[0], amount: "900" }];
  const once = addShopping(d, req, "a");
  assert.equal(once.shopping[0].amount, 100);
  assert.equal(addShopping(once, req, "a").shopping[0].amount, 100);
  assert.equal(addShopping(once, req, "b").shopping[0].amount, 1000);
  assert.equal(prices(d, line.name, "kg").rows[0].price, 110);
  assert.equal(prices(d, line.name, "個").rows.length, 0);
  assert.equal(
    report({ ...cook(d, meal), mealPrice: 700 }, "2025-02").saved,
    1070,
  );
  assert.equal(
    summarize([
      {
        ...tx,
        amount: 1000,
        items: [line, { ...line, price: "120", category: "日用品" }],
      },
    ]).food,
    880,
  );
  assert.ok(recommend(empty).every((x) => x.result.missing.length));
});
test("月末・過去の反映済み月・未到来・再実行", () => {
  const data = {
    ...empty,
    recurringExpenses: [
      {
        id: "r",
        frequency: "monthly",
        status: "active",
        paymentDay: 31,
        automatic: true,
        start: "2025-01-01",
        reflectedMonthKeys: ["2025-01"],
      },
    ],
  };
  const once = reflect(data, "2025-03-01");
  assert.deepEqual(
    once.transactions.map((t) => t.date),
    ["2025-02-28"],
  );
  assert.equal(reflect(once, "2025-03-01"), once);
});

test("同じ材料が複数行、人数変更、一部だけ購入、調理で買い物需要解除", () => {
  const m = { name: "豚ひき肉", amount: "500", unit: "g" };
  const list = addShopping(d, [m, m], "recipe");
  assert.equal(list.shopping[0].amount, 200);
  assert.equal(
    addShopping(list, [{ ...m, amount: "1100" }], "recipe").shopping[0].amount,
    300,
  );
  const partial = purchase(list, {
    ...tx,
    id: "tx2",
    items: [
      {
        ...line,
        id: "line2",
        count: "1",
        amount: "50",
        shoppingId: list.shopping[0].id,
      },
    ],
  });
  const { syncShopping } = require("../src/lib/recipes.ts");
  assert.equal(syncShopping(partial).shopping[0].amount, 150);
  assert.equal(
    syncShopping(cook(partial, { ...meal, recipeId: "recipe" })).shopping
      .length,
    0,
  );
});
test("消費期限・換算登録・原価不明の調味料・調理後に小分けしてから取消", () => {
  const stock = {
    ...d,
    ingredients: [
      { ...d.ingredients[0], conversion: { amount: 0.01, unit: "個" } },
    ],
  };
  const m = { name: line.name, amount: "3", unit: "個" };
  assert.equal(plan(stock, [m]).total, 330);
  const cooked = cook(stock, {
    ...meal,
    materials: [m, { name: "塩", amount: "1", unit: "少々", skip: true }],
  });
  assert.equal(cooked.cookedDishes[0].totalCost, 330);
  assert.equal(cooked.cookedDishes[0].ingredients[1].costAmount, null);
  const back = cancelDish(
    { ...cooked, ingredients: split(cooked.ingredients[0], 4, true) },
    "dish",
  );
  assert.equal(
    back.ingredients.reduce((s, i) => s + quantity(i.quantity), 0),
    800,
  );
  assert.equal(
    back.ingredients.reduce((s, i) => s + cost(i), 0),
    880,
  );
  assert.equal(
    plan(
      {
        ...d,
        ingredients: [
          {
            ...d.ingredients[0],
            expiryDate: "2024-01-01",
            expiryType: "use_by",
          },
        ],
      },
      meal.materials,
    ).rows[0].short,
    300,
  );
});

test("代用食材を自動消費せず、異なる部位の価格を混ぜない", () => {
  const meat = {
    ...d,
    ingredients: [{ ...d.ingredients[0], name: "豚ロース" }],
  };
  assert.ok(!matchIngredients("豚バラ", "豚ロース"));
  assert.equal(prices(meat, "豚バラ", "g").rows.length, 0);
  assert.ok(
    recommend(meat).some(
      (row) => row.substitutes.includes("豚ロース") && !row.used.length,
    ),
  );
});
test("Lとml・質量と容量の区別・廃棄額・履歴のない未計算分", () => {
  const liquid = {
    ...d,
    ingredients: [
      {
        ...d.ingredients[0],
        name: "牛乳",
        unit: "L",
        quantity: "1",
        original: 1,
        price: 218,
      },
    ],
  };
  assert.equal(
    plan(liquid, [{ name: "牛乳", unit: "ml", amount: "500" }]).total,
    109,
  );
  assert.equal(
    plan(liquid, [{ name: "牛乳", unit: "g", amount: "500" }]).rows[0].short,
    500,
  );
  const discarded = consume(liquid.ingredients[0], 0.5, true);
  assert.equal(
    report(
      { ...liquid, ingredients: [discarded] },
      discarded.waste[0].date.slice(0, 7),
    ).waste,
    109,
  );
  assert.throws(() =>
    decode(
      JSON.stringify({ ...empty, ingredients: [{ ...discarded, store: {} }] }),
    ),
  );
});

test("日本語OCRの文字間空白と丸数字・円の誤認を補正", () => {
  const parsed = parseReceipt(
    "ス ー パ ー 青 葉\n豚 ひ き 肉 ⑧00g 880M\n卵 ⑩ 個 ②⑤⑧ 円\n合 計 ⑪③⑧ 円",
  );
  assert.equal(parsed.store, "スーパー青葉");
  assert.equal(parsed.items[0].name, "豚ひき肉");
  assert.equal(parsed.items[0].price, "880");
  assert.equal(parsed.total, "1138");
});
