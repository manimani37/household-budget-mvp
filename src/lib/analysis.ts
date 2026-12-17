import type {
  HouseholdData as Data,
  Transaction,
  IngredientUnit,
  RecurringExpense,
} from "@/types/domain";
import { foods } from "@/types/domain";
import { getRecurringOccurrencesForMonth } from "./calculations";
import { todayIso, toIsoDate } from "./date";
import { cost, base, factor } from "./units";
import { identity } from "./cooking";
import { subtotal } from "./purchase";
export function sum<T>(rows: T[], get: (x: T) => number) {
  return rows.reduce((s, x) => s + get(x), 0);
}
export function monthShift(m: string, n: number) {
  const [y, k] = m.split("-").map(Number);
  return toIsoDate(new Date(y, k - 1 + n, 1)).slice(0, 7);
}
export function pending(t: Transaction) {
  return t.planned ?? t.date > todayIso();
}
export function outstanding(r: RecurringExpense, m: string) {
  if (r.reflectedMonthKeys.includes(m)) return [];
  return getRecurringOccurrencesForMonth(r, m).filter(
    (day) =>
      day >= (r.automatic ? (r.start ?? "") : "") &&
      !r.reflectedDates?.includes(day),
  );
}
export function reflect(
  data: Data,
  today = todayIso(),
  manual?: string,
  month = today.slice(0, 7),
): Data {
  const transactions: Transaction[] = [];
  const now = new Date().toISOString();
  const recurringExpenses = data.recurringExpenses.map((r) => {
    if (manual ? r.id !== manual : !r.automatic) return r;
    const dates: string[] = [];
    let m = manual ? month : r.start?.slice(0, 7) || month;
    if (!/^\d{4}-\d{2}$/.test(m) || m < "1900-01") m = month;
    for (; m <= month; m = monthShift(m, 1)) {
      if (r.reflectedMonthKeys.includes(m)) continue;
      for (const date of outstanding(r, m)) {
        if (!manual && date > today) continue;
        dates.push(date);
        const id = r.id + "-" + date;
        if (!data.transactions.some((t) => t.id === id))
          transactions.push({
            id,
            type: "expense",
            amount: r.amount,
            category: r.category,
            paymentMethod: r.paymentMethod,
            date,
            memo: [r.name, r.memo].filter(Boolean).join(" / "),
            recurringId: r.id,
            createdAt: now,
            updatedAt: now,
          });
      }
    }
    return dates.length
      ? { ...r, reflectedDates: [...(r.reflectedDates ?? []), ...dates] }
      : r;
  });
  return transactions.length
    ? {
        ...data,
        transactions: [...transactions, ...data.transactions],
        recurringExpenses,
      }
    : data;
}
export function summarize(list: Transaction[]) {
  const actual = list.filter((t) => !pending(t));
  const income = sum(
    actual.filter((t) => t.type === "income"),
    (x) => x.amount,
  );
  const expenses = actual.filter((t) => t.type === "expense");
  const expense = sum(expenses, (x) => x.amount);
  const categories: Record<string, number> = Object.create(null);
  for (const t of expenses) {
    const items = t.items ?? [],
      total = subtotal(items);
    if (!total) {
      categories[t.category] = (categories[t.category] ?? 0) + t.amount;
      continue;
    }
    // Allocate discounts, tax and receipt differences proportionately, rounding cumulative yen.
    let running = 0,
      allocated = 0;
    for (const x of items) {
      running += Number(x.price);
      const next = Math.round((t.amount * running) / total);
      categories[x.category] = (categories[x.category] ?? 0) + next - allocated;
      allocated = next;
    }
  }
  const food = sum(["食費", ...foods], (k) => categories[k] ?? 0);
  return {
    income,
    expense,
    balance: income - expense,
    categories,
    food,
    expenses,
    planned: list.filter(pending),
  };
}
export function rank(values: string[]) {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5);
}
export function report(data: Data, month: string) {
  const list = data.transactions.filter((t) => t.date.startsWith(month));
  const dishes = data.cookedDishes.filter((d) =>
    d.cookedDate.startsWith(month),
  );
  const full = dishes.filter(
    (d) =>
      d.totalCost !== null && d.ingredients.every((i) => i.costAmount !== null),
  );
  const total = sum(full, (d) => d.totalCost ?? 0),
    people = sum(full, (d) => d.servings);
  const finished = data.ingredients.filter((i) =>
    i.finishedDate?.startsWith(month),
  );
  const buys = data.ingredients.filter(
    (i) =>
      !i.sample &&
      i.purchaseDate.startsWith(month) &&
      (!i.parentId || i.id === i.parentId),
  );
  return {
    ...summarize(list),
    list,
    dishes,
    servings: sum(dishes, (d) => d.servings),
    average: people ? total / people : null,
    saved: people && data.mealPrice ? people * data.mealPrice - total : null,
    excluded: dishes.length - full.length,
    used: finished.filter((i) => i.status === "used").length,
    waste: sum(data.ingredients, (i) =>
      sum(
        (i.waste ?? []).filter((w) => w.date.startsWith(month)),
        (w) => w.cost ?? 0,
      ),
    ),
    fridge: sum(
      data.ingredients.filter((i) => i.status === "active"),
      (i) => cost(i) ?? 0,
    ),
    top: rank(dishes.map((d) => d.name)),
    frequent: rank(buys.map((i) => i.name)),
  };
}
export function prices(
  data: Data,
  name: string,
  unit: IngredientUnit,
  since = "",
) {
  const key = identity(data);
  const size = ["g", "ml"].includes(base(unit)) ? 100 : 1;
  const rows = data.ingredients
    .filter(
      (i) =>
        !i.sample &&
        !i.unverified &&
        i.store?.trim() &&
        i.price > 0 &&
        i.original > 0 &&
        (!i.parentId || i.parentId === i.id) &&
        key(i.name) === key(name) &&
        base(i.unit) === base(unit) &&
        i.purchaseDate >= since &&
        i.purchaseDate <= todayIso(),
    )
    .map((i) => ({
      store: i.store!,
      date: i.purchaseDate,
      price: (i.price * size) / (i.original * factor(i.unit)),
      created: i.createdAt,
    }))
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.created ?? "").localeCompare(a.created ?? ""),
    );
  const stores = [...new Set(rows.map((x) => x.store))].map((store) => {
    const group = rows.filter((x) => x.store === store);
    return {
      store,
      average: sum(group, (x) => x.price) / group.length,
      count: group.length,
    };
  });
  return { rows, stores, label: size + base(unit), size };
}
