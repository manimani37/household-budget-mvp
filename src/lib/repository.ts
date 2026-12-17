import type {
  CookedDish,
  CookedDishIngredient,
  CookingCostStatus,
  ExpiryType,
  HouseholdData,
  Ingredient,
  IngredientDictionaryItem,
  IngredientUnit,
  OpenedStatus,
  RecurringExpense,
  RecurringExpenseFrequency,
  RecurringExpenseStatus,
  RecipeRating,
  StorageLocation,
  UserRecipe,
} from "@/types/domain";
import { ingredientUnitOptions } from "@/types/domain";

import { quantity } from "./units";
export const OLD_KEY = "manual-household-mvp:v1";
export const STORAGE_KEY = "manual-household-mvp:v2";

export const emptyHouseholdData: HouseholdData = {
  schemaVersion: 2,
  budgets: {},
  mealPrice: 0,
  theme: "auto",
  shopping: [],
  favorites: [],
  transactions: [],
  ingredients: [],
  userRecipes: [],
  userIngredientDictionary: [],
  cookedDishes: [],
  recurringExpenses: [],
};

// Keep the original key untouched. Validate before importing or replacing any state.
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("家計簿の形式またはバージョンを確認してください。");
}
function validRows(value: unknown) {
  check(Array.isArray(value));
  const ids = new Set<string>();
  for (const row of value) {
    check(row && typeof row.id === "string" && row.id && !ids.has(row.id));
    ids.add(row.id);
  }
}
export function decode(raw: string): HouseholdData {
  const parsed = JSON.parse(raw);
  check(parsed && [undefined, 1, 2].includes(parsed.schemaVersion));
  check(
    Array.isArray(parsed.transactions) && Array.isArray(parsed.ingredients),
  );
  const old = parsed.schemaVersion !== 2;
  if (!old)
    for (const key of Object.keys(emptyHouseholdData))
      check(Object.hasOwn(parsed, key));
  const data: HouseholdData = {
    ...emptyHouseholdData,
    ...parsed,
    schemaVersion: 2,
  };
  for (const rows of [
    data.transactions,
    data.ingredients,
    data.cookedDishes,
    data.recurringExpenses,
    data.userRecipes,
    data.userIngredientDictionary,
    data.shopping,
  ])
    validRows(rows);
  if (old) {
    data.ingredients = data.ingredients.map(normalizeIngredient);
    data.userRecipes = data.userRecipes.map(normalizeUserRecipe);
    data.userIngredientDictionary = data.userIngredientDictionary.map(
      normalizeIngredientDictionaryItem,
    );
    data.cookedDishes = data.cookedDishes.map(normalizeCookedDish);
    data.recurringExpenses = data.recurringExpenses.map(
      normalizeRecurringExpense,
    );
    for (const i of data.ingredients) {
      // V1 stores remaining quantity and full purchase price. Recover the largest recorded pre-use quantity.
      const used = data.cookedDishes
        .flatMap((d) => d.ingredients)
        .filter(
          (x) =>
            x.ingredientId === i.id &&
            x.stockUnit === i.unit &&
            x.stockQuantityAfter !== null,
        );
      for (const x of used)
        i.original = Math.max(i.original, x.stockQuantityBefore ?? 0);
      if (i.status === "discarded") {
        i.discarded = quantity(i.quantity);
        i.waste = [
          {
            date: i.updatedAt.slice(0, 10),
            cost:
              i.price && i.original
                ? (i.price * i.discarded) / i.original
                : null,
          },
        ];
      }
      if (i.status !== "active") i.quantity = "0";
      if (i.status !== "active") i.finishedDate = i.updatedAt.slice(0, 10);
    }
  }
  validate(data);
  return data;
}
function validate(data: HouseholdData) {
  const str = (s: unknown) => typeof s === "string";
  const pos = (n: number) => Number.isFinite(n) && n >= 0;
  const strings = (v: string[]) => Array.isArray(v) && v.every(str);
  const opt = (x: unknown) => x === undefined || str(x);
  const validMaterial = (
    v: HouseholdData["userRecipes"][number]["materials"][number],
  ) =>
    v &&
    str(v.name) &&
    opt(v.note) &&
    opt(v.lot) &&
    str(v.amount) &&
    ingredientUnitOptions.includes(v.unit);
  check(
    ["light", "dark", "auto"].includes(data.theme) &&
      pos(data.mealPrice) &&
      strings(data.favorites) &&
      data.budgets &&
      !Array.isArray(data.budgets) &&
      typeof data.budgets === "object" &&
      Object.values(data.budgets).every(pos),
  );
  for (const t of data.transactions) {
    check(
      pos(t.amount) &&
        str(t.date) &&
        str(t.category) &&
        str(t.memo) &&
        ["expense", "income"].includes(t.type) &&
        opt(t.store) &&
        opt(t.paymentMethod) &&
        opt(t.createdAt),
    );
    if (t.items) {
      validRows(t.items);
      check(
        t.items.every(
          (x) =>
            validMaterial(x) &&
            str(x.category) &&
            str(x.price) &&
            pos(Number(x.price)) &&
            str(x.count) &&
            pos(Number(x.count)),
        ),
      );
    }
  }
  for (const i of data.ingredients)
    check(
      str(i.name) &&
        opt(i.store) &&
        opt(i.memo) &&
        opt(i.createdAt) &&
        opt(i.frozenDate) &&
        opt(i.openedDate) &&
        opt(i.finishedDate) &&
        (!i.waste ||
          (Array.isArray(i.waste) &&
            i.waste.every(
              (w) => str(w.date) && (w.cost === null || pos(w.cost)),
            ))) &&
        str(i.purchaseDate) &&
        str(i.expiryDate) &&
        str(i.quantity) &&
        pos(i.price) &&
        pos(i.original) &&
        ingredientUnitOptions.includes(i.unit) &&
        ["active", "used", "discarded"].includes(i.status) &&
        (!i.conversion ||
          (pos(i.conversion.amount) &&
            ingredientUnitOptions.includes(i.conversion.unit))),
    );
  for (const r of data.userRecipes)
    check(
      str(r.name) &&
        str(r.notes) &&
        str(r.genre) &&
        strings(r.requiredIngredients) &&
        strings(r.optionalIngredients) &&
        Array.isArray(r.materials) &&
        r.materials.every(validMaterial) &&
        pos(r.servings) &&
        r.servings > 0 &&
        pos(r.cookingTimeMinutes) &&
        opt(r.url) &&
        opt(r.photo) &&
        opt(r.improvement) &&
        (!r.rating || pos(r.rating)),
    );
  for (const d of data.cookedDishes)
    check(
      str(d.name) &&
        opt(d.memo) &&
        opt(d.referenceRecipeTitle) &&
        opt(d.referenceRecipeUrl) &&
        opt(d.photoUrl) &&
        (d.costPerServing == null || pos(d.costPerServing)) &&
        str(d.cookedDate) &&
        pos(d.servings) &&
        (d.totalCost === null || pos(d.totalCost)) &&
        Array.isArray(d.ingredients) &&
        d.ingredients.every(
          (x) =>
            x &&
            str(x.ingredientName) &&
            opt(x.note) &&
            str(x.unit) &&
            pos(x.usedQuantity) &&
            (x.stockQuantityBefore === null || pos(x.stockQuantityBefore)) &&
            (x.stockQuantityAfter === null || pos(x.stockQuantityAfter)) &&
            (x.costAmount === null || pos(x.costAmount)),
        ) &&
        (!d.materials || d.materials.every(validMaterial)),
    );
  for (const i of data.userIngredientDictionary)
    check(
      str(i.displayName) &&
        str(i.category) &&
        [i.tags, i.aliases, i.recipeCategories, i.compatibleIngredients].every(
          strings,
        ) &&
        pos(i.defaultExpiryDays),
    );
  for (const i of data.recurringExpenses)
    check(
      str(i.name) &&
        opt(i.start) &&
        opt(i.memo) &&
        pos(i.amount) &&
        strings(i.reflectedMonthKeys) &&
        (!i.reflectedDates || strings(i.reflectedDates)) &&
        pos(i.paymentDay) &&
        pos(i.paymentMonth) &&
        str(i.category),
    );
  for (const i of data.shopping)
    check(
      str(i.name) &&
        strings(i.sources) &&
        (!i.allocations ||
          (Array.isArray(i.allocations) &&
            i.allocations.every((a) => str(a.source) && pos(a.amount)))) &&
        pos(i.amount) &&
        ingredientUnitOptions.includes(i.unit),
    );
}
export interface HouseholdRepository {
  load(): HouseholdData;
  save(data: HouseholdData): void;
}
export class LocalStorageHouseholdRepository implements HouseholdRepository {
  private snapshot: string | null | undefined;
  load() {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const source = raw ?? window.localStorage.getItem(OLD_KEY);
    const data =
      source === null ? structuredClone(emptyHouseholdData) : decode(source);
    this.snapshot = raw;
    return data;
  }
  save(data: HouseholdData) {
    if (this.snapshot !== window.localStorage.getItem(STORAGE_KEY))
      throw Error("別のタブで更新されました。再読み込みしてください。");
    const raw = JSON.stringify(data);
    decode(raw);
    window.localStorage.setItem(STORAGE_KEY, raw);
    this.snapshot = raw;
  }
}

export function csv(data: HouseholdData) {
  const rows = [
    [
      "種類",
      "日付",
      "項目",
      "金額（円）",
      "店舗",
      "数量",
      "単位",
      "メモ",
      "状態",
      "決済",
    ],
    ...data.transactions.map((t) => [
      t.type === "income" ? "収入" : "支出",
      t.date,
      t.category,
      t.amount,
      t.store,
      "",
      "",
      t.memo,
      t.planned ? "予定" : "確定",
      t.paymentMethod,
    ]),
    ...data.ingredients.map((i) => [
      "在庫",
      i.purchaseDate,
      i.name,
      i.price,
      i.store,
      i.quantity,
      i.unit,
      i.memo,
      i.status,
    ]),
    ...data.cookedDishes.map((d) => [
      "調理",
      d.cookedDate,
      d.name,
      d.totalCost,
      "",
      d.servings,
      "人前",
      d.memo,
    ]),
  ];
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v ?? "")
                .replace(/^([\s]*[=+@-])/, "'$1")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n")
  );
}

function normalizeIngredient(value: unknown): Ingredient {
  const source = (value ?? {}) as Partial<Ingredient> & {
    price?: unknown;
    expiryType?: unknown;
    openedStatus?: unknown;
    storageLocation?: unknown;
    unit?: unknown;
  };
  const now = new Date().toISOString();
  const expiryDate =
    typeof source.expiryDate === "string" ? source.expiryDate : "";

  return {
    id: typeof source.id === "string" ? source.id : createId("food"),
    name: typeof source.name === "string" ? source.name : "",
    original: quantity(String(source.quantity ?? 1)),
    unverified: true,
    price: normalizePrice(source.price),
    quantity: String(source.quantity ?? 1),
    unit: normalizeUnit(source.unit),
    purchaseDate:
      typeof source.purchaseDate === "string" ? source.purchaseDate : "",
    expiryDate,
    expiryType: normalizeExpiryType(source.expiryType, expiryDate),
    storageLocation: normalizeStorageLocation(source.storageLocation),
    openedStatus: normalizeOpenedStatus(source.openedStatus),
    status:
      source.status === "used" || source.status === "discarded"
        ? source.status
        : "active",
    memo: typeof source.memo === "string" ? source.memo : "",
    createdAt: typeof source.createdAt === "string" ? source.createdAt : now,
    updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : now,
  };
}

function normalizeUserRecipe(value: unknown): UserRecipe {
  const source = (value ?? {}) as Partial<UserRecipe> & {
    cookingTimeMinutes?: unknown;
    easeLevel?: unknown;
    savingLevel?: unknown;
  };
  const now = new Date().toISOString();

  return {
    id: typeof source.id === "string" ? source.id : createId("recipe"),
    name: typeof source.name === "string" ? source.name : "",
    servings: 1,
    materials: normalizeStringArray(source.requiredIngredients).map((name) => ({
      name,
      amount: "",
      unit: "個",
    })),
    requiredIngredients: normalizeStringArray(source.requiredIngredients),
    optionalIngredients: normalizeStringArray(source.optionalIngredients),
    notes: typeof source.notes === "string" ? source.notes : "",
    cookingTimeMinutes: normalizeCookingTime(source.cookingTimeMinutes),
    genre: typeof source.genre === "string" ? source.genre : "自作",
    easeLevel: normalizeRecipeRating(source.easeLevel),
    savingLevel: normalizeRecipeRating(source.savingLevel),
    createdAt: typeof source.createdAt === "string" ? source.createdAt : now,
    updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : now,
  };
}

function normalizeIngredientDictionaryItem(
  value: unknown,
): IngredientDictionaryItem {
  const source = (value ?? {}) as Partial<IngredientDictionaryItem> & {
    defaultExpiryDays?: unknown;
    storageType?: unknown;
  };
  const now = new Date().toISOString();
  const displayName =
    typeof source.displayName === "string" ? source.displayName.trim() : "";
  const id =
    typeof source.id === "string" && source.id
      ? source.id
      : createId("ingredient_dict");

  return {
    id,
    displayName,
    aliases: normalizeStringArray(source.aliases),
    category:
      typeof source.category === "string" && source.category.trim()
        ? source.category.trim()
        : "未分類",
    storageType: normalizeStorageLocation(source.storageType),
    defaultExpiryDays: normalizeExpiryDays(source.defaultExpiryDays),
    recipeCategories: normalizeStringArray(source.recipeCategories),
    tags: normalizeStringArray(source.tags),
    compatibleIngredients: normalizeStringArray(source.compatibleIngredients),
    groupId:
      typeof source.groupId === "string" && source.groupId.trim()
        ? source.groupId.trim()
        : id,
    isUserDefined: true,
    createdAt: typeof source.createdAt === "string" ? source.createdAt : now,
    updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : now,
  };
}

function normalizeCookedDish(value: unknown): CookedDish {
  const source = (value ?? {}) as Partial<CookedDish> & {
    servings?: unknown;
    totalCost?: unknown;
    costPerServing?: unknown;
  };
  const now = new Date().toISOString();

  return {
    id: typeof source.id === "string" ? source.id : createId("dish"),
    name: typeof source.name === "string" ? source.name : "",
    cookedDate: typeof source.cookedDate === "string" ? source.cookedDate : "",
    servings: normalizePositiveNumber(source.servings, 1),
    ingredients: Array.isArray(source.ingredients)
      ? source.ingredients.map((ingredient) =>
          normalizeCookedDishIngredient(ingredient),
        )
      : [],
    memo: typeof source.memo === "string" ? source.memo : "",
    referenceRecipeTitle:
      typeof source.referenceRecipeTitle === "string"
        ? source.referenceRecipeTitle
        : "",
    referenceRecipeUrl:
      typeof source.referenceRecipeUrl === "string"
        ? source.referenceRecipeUrl
        : "",
    photoUrl: typeof source.photoUrl === "string" ? source.photoUrl : "",
    totalCost: normalizeNullableNumber(source.totalCost),
    costPerServing: normalizeNullableNumber(source.costPerServing),
    createdAt: typeof source.createdAt === "string" ? source.createdAt : now,
    updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : now,
  };
}

function normalizeCookedDishIngredient(value: unknown): CookedDishIngredient {
  const source = (value ?? {}) as Partial<CookedDishIngredient> & {
    usedQuantity?: unknown;
    stockQuantityBefore?: unknown;
    stockQuantityAfter?: unknown;
    costAmount?: unknown;
    unit?: unknown;
    stockUnit?: unknown;
    costStatus?: unknown;
  };

  return {
    id: typeof source.id === "string" ? source.id : createId("dish_ingredient"),
    ingredientId:
      typeof source.ingredientId === "string" ? source.ingredientId : null,
    ingredientName:
      typeof source.ingredientName === "string" ? source.ingredientName : "",
    canonicalName:
      typeof source.canonicalName === "string" ? source.canonicalName : "",
    usedQuantity: normalizePositiveNumber(source.usedQuantity, 0),
    unit: normalizeUnit(source.unit),
    stockQuantityBefore: normalizeNullableNumber(source.stockQuantityBefore),
    stockQuantityAfter: normalizeNullableNumber(source.stockQuantityAfter),
    stockUnit:
      typeof source.stockUnit === "string" &&
      ingredientUnitOptions.includes(source.stockUnit as IngredientUnit)
        ? (source.stockUnit as IngredientUnit)
        : null,
    costAmount: normalizeNullableNumber(source.costAmount),
    costStatus: normalizeCookingCostStatus(source.costStatus),
    note: typeof source.note === "string" ? source.note : "",
  };
}

function normalizeRecurringExpense(value: unknown): RecurringExpense {
  const source = (value ?? {}) as Partial<RecurringExpense> & {
    amount?: unknown;
    frequency?: unknown;
    paymentDay?: unknown;
    paymentMonth?: unknown;
    paymentMethod?: unknown;
    status?: unknown;
  };
  const now = new Date().toISOString();

  return {
    id: typeof source.id === "string" ? source.id : createId("recurring"),
    name: typeof source.name === "string" ? source.name : "",
    amount: normalizePrice(source.amount),
    category: typeof source.category === "string" ? source.category : "その他",
    frequency: normalizeRecurringFrequency(source.frequency),
    paymentDay: normalizeRecurringPaymentDay(
      source.paymentDay,
      source.frequency,
    ),
    paymentMonth: normalizeRecurringPaymentMonth(source.paymentMonth),
    paymentMethod: normalizePaymentMethod(source.paymentMethod),
    memo: typeof source.memo === "string" ? source.memo : "",
    status: normalizeRecurringStatus(source.status),
    reflectedMonthKeys: normalizeStringArray(source.reflectedMonthKeys),
    createdAt: typeof source.createdAt === "string" ? source.createdAt : now,
    updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : now,
  };
}

function normalizePrice(value: unknown): number {
  const price = typeof value === "number" ? value : Number(value);
  return Number.isFinite(price) && price > 0 ? price : 0;
}

function normalizePositiveNumber(value: unknown, fallback: number): number {
  const numberValue = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numberValue) && numberValue >= 0
    ? numberValue
    : fallback;
}

function normalizeNullableNumber(value: unknown): number | null {
  if (value == null) return null;
  const numberValue = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numberValue) && numberValue >= 0 ? numberValue : null;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeCookingTime(value: unknown): number {
  const minutes = typeof value === "number" ? value : Number(value);
  return Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 10;
}

function normalizeExpiryDays(value: unknown): number {
  const days = typeof value === "number" ? value : Number(value);
  return Number.isFinite(days) && days >= 0 ? Math.round(days) : 7;
}

function normalizeRecipeRating(value: unknown): RecipeRating {
  const rating = typeof value === "number" ? value : Number(value);
  if (rating >= 1 && rating <= 5) {
    return Math.round(rating) as RecipeRating;
  }

  return 3;
}

function normalizeCookingCostStatus(value: unknown): CookingCostStatus {
  if (
    value === "calculated" ||
    value === "missing_price" ||
    value === "missing_quantity" ||
    value === "unit_mismatch" ||
    value === "not_in_stock" ||
    value === "invalid_usage" ||
    value === "excluded"
  ) {
    return value;
  }

  return "excluded";
}

function normalizeRecurringFrequency(
  value: unknown,
): RecurringExpenseFrequency {
  return value === "weekly" || value === "yearly" ? value : "monthly";
}

function normalizeRecurringStatus(value: unknown): RecurringExpenseStatus {
  return value === "paused" ? "paused" : "active";
}

function normalizeRecurringPaymentDay(
  value: unknown,
  frequency: unknown,
): number {
  const day = typeof value === "number" ? value : Number(value);
  if (frequency === "weekly") {
    return Number.isFinite(day) && day >= 0 && day <= 6 ? Math.round(day) : 1;
  }

  return Number.isFinite(day) && day >= 1 && day <= 31 ? Math.round(day) : 1;
}

function normalizeRecurringPaymentMonth(value: unknown): number {
  const month = typeof value === "number" ? value : Number(value);
  return Number.isFinite(month) && month >= 1 && month <= 12
    ? Math.round(month)
    : 1;
}

function normalizePaymentMethod(
  value: unknown,
): RecurringExpense["paymentMethod"] {
  if (
    value === "cash" ||
    value === "paypay" ||
    value === "credit_card" ||
    value === "transit_ic" ||
    value === "bank_transfer" ||
    value === "other"
  ) {
    return value;
  }

  return "credit_card";
}

function normalizeUnit(value: unknown): IngredientUnit {
  return typeof value === "string" &&
    ingredientUnitOptions.includes(value as IngredientUnit)
    ? (value as IngredientUnit)
    : "その他";
}

function normalizeExpiryType(value: unknown, expiryDate: string): ExpiryType {
  if (value === "best_before" || value === "use_by" || value === "none") {
    return value;
  }

  return expiryDate ? "best_before" : "none";
}

function normalizeStorageLocation(value: unknown): StorageLocation {
  if (
    value === "room" ||
    value === "fridge" ||
    value === "freezer" ||
    value === "vegetable_room" ||
    value === "opened_fridge" ||
    value === "other"
  ) {
    return value;
  }

  if (value === "pantry") {
    return "room";
  }

  return "fridge";
}

function normalizeOpenedStatus(value: unknown): OpenedStatus {
  return value === "opened" ? "opened" : "unopened";
}

export function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}_${crypto.randomUUID()}`;
  }

  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}
