import type {
  HouseholdData as Data,
  Ingredient,
  Material,
  CookedDish,
  CookedDishIngredient,
} from "@/types/domain";
import {
  getCanonicalIngredient,
  mergeIngredientDictionaries,
  normalizeIngredientName,
} from "./ingredients";
import { cost, quantity, yieldRate, rounded } from "./units";
import { todayIso } from "./date";
import { createId } from "./repository";

export function identity(data: Data) {
  const dict = mergeIngredientDictionaries(data.userIngredientDictionary);
  const cache = new Map<string, string>();
  return (name: string) => {
    if (!cache.has(name))
      cache.set(
        name,
        normalizeIngredientName(
          getCanonicalIngredient(name, dict).canonicalName,
        ),
      );
    return cache.get(name)!;
  };
}
export function usable(i: Ingredient, date = todayIso()) {
  return (
    i.status === "active" &&
    quantity(i.quantity) > 0 &&
    i.purchaseDate <= date &&
    !(i.expiryType === "use_by" && i.expiryDate && i.expiryDate < date)
  );
}
export function scale(materials: Material[], n: number, base: number) {
  return materials.map((m) => ({
    ...m,
    amount:
      m.amount && n !== base
        ? String(rounded((quantity(m.amount) * n) / base))
        : m.amount,
  }));
}
export function plan(
  data: Data,
  materials: Material[],
  date = todayIso(),
  key = identity(data),
) {
  const stock = data.ingredients
    .filter((i) => usable(i, date))
    .sort(
      (a, b) =>
        (a.expiryDate || "9999").localeCompare(b.expiryDate || "9999") ||
        a.purchaseDate.localeCompare(b.purchaseDate),
    );
  const balance = new Map(stock.map((i) => [i.id, quantity(i.quantity)]));
  const ingredients: CookedDishIngredient[] = [];
  const rows = materials.map((m, index) => {
    const needed = quantity(m.amount);
    const choices = stock.filter(
      (i) => key(i.name) === key(m.name) && yieldRate(i, m.unit) > 0,
    );
    const lots = m.lot ? choices.filter((i) => m.lot === i.id) : choices;
    const available = lots.reduce(
      (s, i) => s + balance.get(i.id)! * yieldRate(i, m.unit),
      0,
    );
    let left = needed;
    const parts: CookedDishIngredient[] = [];
    if (!m.skip)
      for (const i of lots) {
        if (left <= 1e-9) break;
        const before = balance.get(i.id)!;
        if (!before) continue;
        const rate = yieldRate(i, m.unit);
        const used = Math.min(left, before * rate);
        const after = rounded(Math.max(0, before - used / rate));
        balance.set(i.id, after);
        left = rounded(left - used);
        const amount = cost(i, before - after);
        parts.push({
          id: index + "-" + i.id,
          ingredientId: i.id,
          ingredientName: m.name,
          canonicalName: key(m.name),
          usedQuantity: used,
          unit: m.unit,
          stockQuantityBefore: before,
          stockQuantityAfter: after,
          stockUnit: i.unit,
          costAmount: amount,
          costStatus: amount === null ? "missing_price" : "calculated",
          note: m.note ?? "",
        });
      }
    if (m.skip)
      parts.push({
        id: String(index),
        ingredientId: null,
        ingredientName: m.name,
        canonicalName: key(m.name),
        usedQuantity: needed,
        unit: m.unit,
        stockQuantityBefore: null,
        stockQuantityAfter: null,
        stockUnit: null,
        costAmount: null,
        costStatus: "excluded",
        note: m.note ?? "",
      });
    ingredients.push(...parts);
    return {
      m,
      available,
      needed,
      choices,
      parts,
      short: m.skip ? 0 : left,
      invalid: !m.name.trim() || (!m.skip && !needed),
    };
  });
  const known = ingredients.filter((i) => i.costAmount !== null);
  const total = known.length
    ? known.reduce((s, i) => s + i.costAmount!, 0)
    : null;
  const missing = rows.filter((r) => r.short > 0 || r.invalid);
  const unknown = rows
    .filter(
      (r) =>
        r.short > 0 || r.invalid || r.parts.some((p) => p.costAmount === null),
    )
    .map((r) => r.m.name);
  return { ingredients, rows, missing, unknown, total, balance };
}
export function cancelDish(data: Data, id: string): Data {
  const dish = data.cookedDishes.find((d) => d.id === id);
  if (!dish) return data;
  const lots = new Map(data.ingredients.map((i) => [i.id, i]));
  // Restore only the delta. Later meals and disposals must remain applied.
  for (const p of dish.ingredients) {
    if (
      !p.ingredientId ||
      p.stockQuantityAfter === null ||
      p.stockQuantityBefore === null
    )
      continue;
    const i = lots.get(p.ingredientId);
    if (!i || i.unit !== p.stockUnit)
      throw Error("元の在庫または単位が見つかりません");
    const n = rounded(
      quantity(i.quantity) + p.stockQuantityBefore - p.stockQuantityAfter,
    );
    if (n > i.original + 1e-8)
      throw Error("購入量を超えるため、元の在庫を確認してください");
    lots.set(i.id, {
      ...i,
      quantity: String(n),
      status: "active",
      finishedDate: undefined,
    });
  }
  return {
    ...data,
    ingredients: [...lots.values()],
    cookedDishes: data.cookedDishes.filter((d) => d.id !== id),
  };
}
export type Meal = Pick<
  CookedDish,
  | "id"
  | "name"
  | "cookedDate"
  | "servings"
  | "memo"
  | "referenceRecipeTitle"
  | "referenceRecipeUrl"
  | "photoUrl"
  | "recipeId"
> & { materials: Material[] };
export function cook(data: Data, meal: Meal, editing = false): Data {
  const previous = data.cookedDishes.find((x) => x.id === meal.id);
  if (previous && !editing) return data;
  if (editing && !previous) throw Error("履歴が変更されました");
  const restored = editing ? cancelDish(data, meal.id) : data;
  if (
    !meal.name.trim() ||
    !(meal.servings > 0) ||
    !meal.cookedDate ||
    meal.cookedDate > todayIso()
  )
    throw Error("料理名・人数・調理日を確認してください");
  const { missing, total, ingredients, balance } = plan(
    restored,
    meal.materials,
    meal.cookedDate,
  );
  if (missing.length) throw Error("分量または在庫が不足しています");
  const now = new Date().toISOString();
  const dish: CookedDish = {
    ...meal,
    ingredients,
    totalCost: total,
    costPerServing: total === null ? null : total / meal.servings,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
  const shopping =
    meal.recipeId && !previous
      ? restored.shopping.map((x) => ({
          ...x,
          allocations: x.allocations?.filter((a) => a.source !== meal.recipeId),
        }))
      : restored.shopping;
  return {
    ...restored,
    shopping,
    cookedDishes: [dish, ...restored.cookedDishes],
    ingredients: restored.ingredients.map((i) => {
      const n = balance.get(i.id);
      if (n === undefined || n === quantity(i.quantity)) return i;
      return {
        ...i,
        quantity: String(n),
        status: n ? "active" : "used",
        finishedDate: n ? undefined : meal.cookedDate,
        updatedAt: now,
      };
    }),
  };
}
export function consume(i: Ingredient, n: number, discard = false): Ingredient {
  const q = quantity(i.quantity);
  if (!n || n > q || n < 0) throw Error("残量の範囲で入力してください");
  return {
    ...i,
    quantity: String(rounded(q - n)),
    waste: discard
      ? [...(i.waste ?? []), { date: todayIso(), cost: cost(i, n) }]
      : i.waste,
    discarded: (i.discarded ?? 0) + (discard ? n : 0),
    status: n === q ? (discard ? "discarded" : "used") : "active",
    finishedDate: n === q ? todayIso() : undefined,
  };
}
export function split(
  i: Ingredient,
  count: number,
  freeze: boolean,
): Ingredient[] {
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > 100 ||
    !quantity(i.quantity)
  )
    throw Error("2〜100個に分けられます");
  const n = quantity(i.quantity) / count;
  const price = cost(i, n) ?? 0;
  return Array.from({ length: count }, (_, j) => ({
    ...i,
    id: j ? createId("portion") : i.id,
    parentId: i.parentId ?? i.id,
    original: j ? n : i.original - n * (count - 1),
    price: j ? price : i.price - price * (count - 1),
    quantity: String(n),
    waste: j ? [] : i.waste,
    discarded: j ? 0 : i.discarded,
    storageLocation: freeze ? "freezer" : i.storageLocation,
    frozenDate: freeze ? todayIso() : i.frozenDate,
  }));
}
