import type {
  HouseholdData as Data,
  UserRecipe,
  RecipeRating,
  Material,
} from "@/types/domain";
import { plan, identity, usable } from "./cooking";
import { quantity, ratio, base, rounded, yieldRate } from "./units";
import { daysUntil } from "./date";
import { createId } from "./repository";
import {
  getCanonicalIngredient,
  mergeIngredientDictionaries,
} from "./ingredients";
import { parseMaterial } from "./purchase";
type RecipeDefinition = {
  id: string;
  title: string;
  subtitle: string;
  requiredIngredients: string[];
  optionalIngredients: string[];
  steps: string[];
  cookingTimeMinutes: number;
  genre: string;
  easeLevel: RecipeRating;
  savingLevel: RecipeRating;
  source: "builtin" | "user";
};

const builtinRecipes: RecipeDefinition[] = [
  {
    id: "builtin-tkg",
    title: "卵かけご飯",
    subtitle: "卵とご飯があればすぐ作れる節約ごはん",
    requiredIngredients: ["卵", "ご飯"],
    optionalIngredients: ["ねぎ", "チーズ"],
    steps: [
      "ご飯を器に盛る",
      "卵をのせ、醤油など家にある調味料で整える",
      "ねぎがあれば散らす",
    ],
    cookingTimeMinutes: 5,
    genre: "朝食",
    easeLevel: 5,
    savingLevel: 5,
    source: "builtin",
  },
  {
    id: "builtin-negi-egg",
    title: "ねぎ卵炒め",
    subtitle: "表記ゆれした卵とねぎも組み合わせて見つけます",
    requiredIngredients: ["卵", "ねぎ"],
    optionalIngredients: ["ご飯", "チーズ", "ハム"],
    steps: [
      "ねぎを食べやすく切る",
      "卵を溶いて、ねぎと一緒に手早く炒める",
      "塩こしょうや醤油で味を整える",
    ],
    cookingTimeMinutes: 10,
    genre: "炒め物",
    easeLevel: 5,
    savingLevel: 4,
    source: "builtin",
  },
  {
    id: "builtin-miso-soup",
    title: "豆腐とねぎの味噌汁",
    subtitle: "期限が近い豆腐やねぎをまとめて使える定番",
    requiredIngredients: ["豆腐", "ねぎ", "味噌"],
    optionalIngredients: ["きのこ", "卵", "ご飯"],
    steps: [
      "豆腐とねぎを食べやすい大きさにする",
      "だしや水で具材を温める",
      "最後に味噌を溶く",
    ],
    cookingTimeMinutes: 12,
    genre: "和食",
    easeLevel: 4,
    savingLevel: 5,
    source: "builtin",
  },
  {
    id: "builtin-oyakodon",
    title: "親子丼",
    subtitle: "鶏肉、卵、玉ねぎがある日の満足度高めの丼",
    requiredIngredients: ["鶏肉", "卵", "玉ねぎ", "ご飯"],
    optionalIngredients: ["ねぎ", "きのこ"],
    steps: [
      "鶏肉と玉ねぎを薄めの味付けで煮る",
      "溶き卵を回し入れて半熟で止める",
      "ご飯にのせ、ねぎがあれば足す",
    ],
    cookingTimeMinutes: 18,
    genre: "丼",
    easeLevel: 4,
    savingLevel: 4,
    source: "builtin",
  },
  {
    id: "builtin-fried-rice",
    title: "卵チャーハン",
    subtitle: "ご飯と卵に、少し余った具材を足して作れます",
    requiredIngredients: ["ご飯", "卵"],
    optionalIngredients: ["ねぎ", "ハム", "ベーコン", "玉ねぎ"],
    steps: [
      "卵とご飯を強めの火で炒める",
      "手持ちの具材を細かく切って加える",
      "醤油や塩こしょうで味を整える",
    ],
    cookingTimeMinutes: 12,
    genre: "炒め物",
    easeLevel: 5,
    savingLevel: 5,
    source: "builtin",
  },
  {
    id: "builtin-pork-sprouts",
    title: "豚肉ともやしの節約炒め",
    subtitle: "安い食材でかさ増ししやすく、期限消費にも向きます",
    requiredIngredients: ["豚肉", "もやし"],
    optionalIngredients: ["ねぎ", "キャベツ", "卵"],
    steps: [
      "豚肉を先に炒める",
      "もやしや野菜を加えて短時間で火を通す",
      "醤油、味噌、塩こしょうなどでまとめる",
    ],
    cookingTimeMinutes: 12,
    genre: "節約料理",
    easeLevel: 5,
    savingLevel: 5,
    source: "builtin",
  },
  {
    id: "builtin-vegetable-soup",
    title: "冷蔵庫整理スープ",
    subtitle: "期限が近い野菜を煮込んで一度に使えます",
    requiredIngredients: ["玉ねぎ", "にんじん"],
    optionalIngredients: [
      "キャベツ",
      "じゃがいも",
      "ベーコン",
      "きのこ",
      "トマト",
    ],
    steps: [
      "野菜を小さめに切る",
      "水と家にある調味料でやわらかくなるまで煮る",
      "余ったご飯や卵を足してもよい",
    ],
    cookingTimeMinutes: 20,
    genre: "スープ",
    easeLevel: 4,
    savingLevel: 4,
    source: "builtin",
  },
  {
    id: "builtin-meat-vegetable",
    title: "肉野菜炒め",
    subtitle: "肉系の食材と野菜をまとめる使い切り案",
    requiredIngredients: ["豚肉", "キャベツ"],
    optionalIngredients: ["もやし", "玉ねぎ", "にんじん", "ねぎ", "卵"],
    steps: [
      "肉を先に炒める",
      "火が通りにくい野菜から加える",
      "醤油、味噌、ポン酢などで味を決める",
    ],
    cookingTimeMinutes: 15,
    genre: "炒め物",
    easeLevel: 4,
    savingLevel: 4,
    source: "builtin",
  },
  {
    id: "builtin-cheese-omelette",
    title: "チーズオムレツ",
    subtitle: "卵に乳製品や加工肉を合わせる簡単メニュー",
    requiredIngredients: ["卵", "チーズ"],
    optionalIngredients: ["玉ねぎ", "ハム", "ベーコン", "トマト"],
    steps: [
      "卵を溶き、チーズを混ぜる",
      "あれば刻んだ具材を先に炒める",
      "卵を流してふんわり火を通す",
    ],
    cookingTimeMinutes: 10,
    genre: "朝食",
    easeLevel: 5,
    savingLevel: 4,
    source: "builtin",
  },
];

const portions: Record<string, string> = {
  ご飯: "150g",
  卵: "1個",
  ねぎ: "1/3本",
  豆腐: "1/2丁",
  味噌: "15g",
  鶏肉: "100g",
  玉ねぎ: "1/2個",
  豚肉: "100g",
  もやし: "1袋",
  にんじん: "1/2本",
  キャベツ: "1/4玉",
  チーズ: "1枚",
};
export const builtins: UserRecipe[] = builtinRecipes.map((r) => ({
  ...r,
  name: r.title,
  notes: r.steps.join("\n"),
  servings: 1,
  materials: r.requiredIngredients.map((name) => ({
    ...parseMaterial(name + portions[name]),
    skip: false,
  })),
  createdAt: "",
  updatedAt: "",
}));
// Simple portions are editable in the cooking preview.
const quickMeals = [
  [
    "そぼろ炒め",
    "豚ひき肉 100g",
    "フライパンでほぐしながら炒める。\n中心まで火が通ったら、手持ちの調味料で味を整える。",
  ],
  [
    "ひき肉と卵の炒め物",
    "ひき肉 100g、卵 1個",
    "ひき肉をほぐしながら中まで火を通す。\n溶き卵を加えて炒める。",
  ],
  [
    "玉ねぎのステーキ",
    "玉ねぎ 1個",
    "輪切りにする。\nフライパンで両面に焼き色をつけ、蓋をして蒸し焼きにする。",
  ],
  [
    "豚ひき肉とキャベツの蒸し煮",
    "豚ひき肉 100g、キャベツ 1/4玉",
    "キャベツをざく切りにする。\n鍋にひき肉とキャベツを重ね、水を少し加えて中までしっかり加熱する。",
  ],
  [
    "豆腐のソテー",
    "豆腐 1/2丁",
    "豆腐の水気を切り、厚めに切る。\nフライパンで両面を焼き、好みの味付けにする。",
  ],
  [
    "キャベツの温サラダ",
    "キャベツ 1/4玉",
    "キャベツを食べやすく切る。\n鍋で蒸して水気を切り、好みの調味料で和える。",
  ],
  [
    "もやしの蒸し焼き",
    "もやし 1袋",
    "もやしをフライパンに広げる。\n水を少量加え、ふたをして火を通す。",
  ],
];
for (const [name, ingredients, notes] of quickMeals) {
  const materials = ingredients.split("、").map(parseMaterial);
  builtins.push({
    id: "builtin-" + name,
    materials,
    requiredIngredients: materials.map((m) => m.name),
    optionalIngredients: [],
    name,
    notes,
    servings: 1,
    genre: "おかず",
    easeLevel: 4,
    savingLevel: 4,
    cookingTimeMinutes: 15,
    createdAt: "",
    updatedAt: "",
  });
}
export function recommend(data: Data) {
  const key = identity(data);
  const dict = mergeIngredientDictionaries(data.userIngredientDictionary);
  const stock = data.ingredients.filter((i) => usable(i));
  return [...data.userRecipes, ...builtins]
    .map((recipe) => {
      const result = plan(data, recipe.materials, undefined, key);
      const used = result.rows.filter((r) =>
        r.parts.some((p) => p.ingredientId),
      );
      const urgent = used.filter((r) =>
        r.parts.some((p) => {
          const i = stock.find((x) => x.id === p.ingredientId);
          return i?.expiryDate && daysUntil(i.expiryDate) <= 5;
        }),
      );
      const substitutes = new Set<string>();
      for (const row of result.missing) {
        const group = getCanonicalIngredient(row.m.name, dict).groupId;
        for (const i of stock)
          if (
            group &&
            group !== "rice" &&
            key(i.name) !== key(row.m.name) &&
            getCanonicalIngredient(i.name, dict).groupId === group &&
            quantity(i.quantity) * yieldRate(i, row.m.unit) >= row.short
          )
            substitutes.add(i.name);
      }
      const recent = data.cookedDishes.some(
        (d) => d.name === recipe.name && daysUntil(d.cookedDate) >= -7,
      );
      const score =
        (!result.missing.length ? 100 : 0) +
        (recipe.id.startsWith("builtin-") ? 0 : 4) +
        urgent.length * 12 +
        used.length * 5 -
        result.missing.length * 4 +
        (recipe.favorite || data.favorites.includes(recipe.id) ? 2 : 0) -
        (recent ? 3 : 0);
      return {
        recipe,
        result,
        used,
        urgent,
        substitutes: [...substitutes],
        recent,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);
}
export type Suggestion = ReturnType<typeof recommend>[number];
// Re-evaluate the combined demand so the same 200g cannot cover two recipes.
export function addShopping(
  data: Data,
  materials: Material[],
  source: string,
): Data {
  const shopping = data.shopping.map((x) => ({
    ...x,
    allocations: (x.allocations ?? []).filter((a) => a.source !== source),
  }));
  const key = identity(data);
  for (const m of materials) {
    if (!m.name || m.skip || !quantity(m.amount)) continue;
    let item = shopping.find(
      (x) => key(x.name) === key(m.name) && ratio(m.unit, x.unit),
    );
    if (!item) {
      item = {
        id: createId("buy"),
        name: m.name,
        unit: base(m.unit),
        amount: 0,
        sources: [],
        checked: false,
        allocations: [],
      };
      shopping.push(item);
    }
    const amount = quantity(m.amount) * ratio(m.unit, item.unit);
    const found = item.allocations.find((a) => a.source === source);
    if (found)
      item.allocations = item.allocations.map((a) =>
        a === found ? { ...a, amount: a.amount + amount } : a,
      );
    else item.allocations.push({ source, amount });
  }
  return syncShopping({ ...data, shopping });
}
export function syncShopping(data: Data): Data {
  if (!data.shopping.length) return data;
  const list = data.shopping
    .map((x) => ({
      ...x,
      demand:
        x.allocations?.reduce((n, a) => n + a.amount, 0) ??
        x.demand ??
        x.amount,
      sources: x.allocations?.map((a) => a.source) ?? x.sources,
    }))
    .filter((x) => x.demand > 0);
  const demand = list.map((x) => ({
    name: x.name,
    unit: x.unit,
    amount: String(x.demand),
  }));
  const { rows } = plan(data, demand);
  return {
    ...data,
    shopping: list.map((x, j) => ({ ...x, amount: rounded(rows[j].short) })),
  };
}
