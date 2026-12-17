import type {
  HouseholdData as Data,
  Ingredient,
  PurchaseLine,
  Transaction,
  Material,
  IngredientUnit,
} from "@/types/domain";
import { ingredientUnitOptions } from "@/types/domain";
import { createId } from "./repository";
import { quantity, rounded } from "./units";
import { todayIso } from "./date";
import { findIngredientByName } from "./ingredients";

export function blankLine(stock = true): PurchaseLine {
  return {
    id: createId("line"),
    name: "",
    count: "1",
    price: "",
    amount: "",
    unit: "個",
    stock,
    category: stock ? "自炊用食材" : "その他",
    storage: "fridge",
    kind: "best_before",
    expiry: "",
  };
}
export function parseMaterial(line: string): Material {
  const text = line
    .normalize("NFKC")
    .replace(/^[・●★\s]+/, "")
    .trim();
  const num = "(\\d+(?:[./]\\d+)?)";
  const spoon = text.match(
    new RegExp("^(.+?)\\s*(大さじ|小さじ)\\s*" + num + "$"),
  );
  const m = text.match(
    new RegExp(
      "^(.+?)\\s*" + num + "\\s*(" + ingredientUnitOptions.join("|") + ")$",
      "i",
    ),
  );
  const unit =
    ingredientUnitOptions.find(
      (u) => u.toLowerCase() === m?.[3].toLowerCase(),
    ) ?? "個";
  if (spoon)
    return {
      name: spoon[1].trim(),
      unit: spoon[2] as IngredientUnit,
      amount: spoon[3],
      skip: true,
    };
  if (text.endsWith("少々"))
    return {
      name: text.slice(0, -2).trim(),
      unit: "少々",
      amount: "1",
      skip: true,
    };
  const name = (m?.[1] ?? text).trim();
  return {
    name,
    unit,
    amount: m?.[2] ?? "",
    skip: findIngredientByName(name)?.category === "調味料",
  };
}
export function parseRecipe(text: string) {
  const lines = text
    .normalize("NFKC")
    .split(/\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const title = lines[0]?.match(/^(.+?)\s*[(]?(\d+)\s*人(?:前|分)?[)]?$/);
  if (title) lines.shift();
  const start = lines.findIndex((x) => /^(手順|作り方)/.test(x));
  const notes =
    start < 0
      ? ""
      : lines
          .splice(start)
          .join("\n")
          .replace(/^(手順|作り方)[:\s]*/, "");
  const materials = lines
    .filter((x) => !/^【?(材料|調味料)】?:?$/.test(x))
    .map(parseMaterial);
  return {
    name: title?.[1] ?? "",
    servings: Number(title?.[2]) || 1,
    materials,
    notes,
  };
}
export function parseReceipt(raw: string) {
  const items: PurchaseLine[] = [];
  let store = "",
    date = todayIso(),
    total = "",
    discount = 0,
    tax = 0;
  for (const line of raw
    .normalize("NFKC")
    .split(/\n/)
    .map((s) =>
      s
        .trim()
        .replace(/(\d),(?=\d{3})/g, "$1")
        .replace(/([ぁ-ヿ一-龠])\s+(?=[ぁ-ヿ一-龠])/g, "$1")
        .replace(/(\s\d{2,})[MH]$/, "$1円"),
    )) {
    if (!line) continue;
    const dt = line.match(/(20\d\d|\d\d)[年./-](\d{1,2})[月./-](\d{1,2})/);
    if (dt) {
      date = [
        dt[1].padStart(4, "20"),
        dt[2].padStart(2, "0"),
        dt[3].padStart(2, "0"),
      ].join("-");
      continue;
    }
    if (
      /電話|TEL|領収|レシート|現金|預り|お釣|釣銭|支払方法|ポイント|カード|PayPay|対象|内税|内消費税|小\s*計|登録番号|担当|レジ番号/i.test(
        line,
      )
    )
      continue;
    const m = line.match(/^(.+?)\s*[¥￥\\-]?\s*(\d+)\s*円?[*※軽]?(?:税込)?$/);
    if (!m) {
      if (!store && !items.length && !/\d/.test(line)) store = line;
      continue;
    }
    if (/合\s*計|お買上計|支払金額/.test(m[1])) {
      total = m[2];
      continue;
    }
    if (/値引|割引|クーポン/.test(m[1])) {
      discount += Number(m[2]);
      continue;
    }
    if (/消費税|外税|税額/.test(m[1])) {
      tax += Number(m[2]);
      continue;
    }
    if (/^[\d\W]+$/u.test(m[1]) && !/[一-龠ぁ-ヿ]/.test(m[1])) continue;
    const label = m[1].replace(/^[※*軽\s]+|[\s_|]+$/g, "");
    const count = label.match(/[×x]\s*(\d+)(?:パック|点|個)?$/i);
    const mat = parseMaterial(count ? label.slice(0, count.index) : label);
    const food = findIngredientByName(mat.name);
    const stock =
      !!food ||
      /肉|野菜|魚|乳|麺|パン|餃子の皮|ニラ|果物|バナナ|りんご/.test(mat.name);
    items.push({
      ...blankLine(stock),
      name: mat.name,
      price: m[2],
      count: count?.[1] ?? "1",
      amount: mat.amount,
      unit: mat.unit,
      storage: food?.storageType ?? "fridge",
    });
  }
  return { items, store, date, total, discount, tax };
}
export const subtotal = (items: PurchaseLine[]) =>
  items.reduce((s, x) => s + Number(x.price), 0);
export function purchase(data: Data, t: Transaction, stockOnly = false): Data {
  if (
    data.transactions.some((x) => x.id === t.id) ||
    data.ingredients.some((i) => i.purchaseId === t.id)
  )
    return data;
  const items = t.items ?? [];
  if (
    !t.date ||
    (!stockOnly && (!Number.isSafeInteger(t.amount) || t.amount <= 0))
  )
    throw Error("日付・合計金額を確認してください");
  const lots: Ingredient[] = [];
  for (const x of items) {
    if (
      !x.name.trim() ||
      !Number.isSafeInteger(+x.count) ||
      +x.count < 1 ||
      !Number.isSafeInteger(+x.price) ||
      +x.price < 0
    )
      throw Error("商品名・購入数・価格を確認してください");
    if (!x.stock) continue;
    if (t.date > todayIso() || t.planned)
      throw Error("購入済みの食材のみ追加できます");
    const amount = rounded(quantity(x.amount) * Number(x.count));
    if (!amount) throw Error(x.name + " の内容量を入力してください");
    lots.push({
      id: x.id,
      name: x.name.trim(),
      original: amount,
      price: Number(x.price),
      quantity: String(amount),
      unit: x.unit,
      purchaseDate: t.date,
      purchaseId: t.id,
      store: t.store,
      estimated: x.estimated,
      expiryDate: x.expiry,
      expiryType: x.expiry ? x.kind : "none",
      storageLocation: x.storage,
      openedStatus: "unopened",
      status: "active",
      memo: stockOnly ? t.memo : "",
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    });
  }
  return {
    ...data,
    ingredients: [...lots, ...data.ingredients],
    transactions: stockOnly ? data.transactions : [t, ...data.transactions],
    shopping: data.shopping.filter(
      (s) => !items.some((x) => x.shoppingId === s.id && !x.stock),
    ),
  };
}
