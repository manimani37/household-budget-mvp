import type { Ingredient, IngredientUnit } from "@/types/domain";
export function quantity(v: string) {
  const m = v
    .normalize("NFKC")
    .replace(/\s/g, "")
    .match(/^(\d+(?:\.\d+)?|\.\d+)(?:\/(\d+))?$/);
  const n = m ? Number(m[1]) / Number(m[2] ?? 1) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}
export function base(u: IngredientUnit) {
  return u === "kg" ? "g" : u === "L" ? "ml" : u;
}
export function factor(u: IngredientUnit) {
  return u === "kg" || u === "L" ? 1000 : 1;
}
export function ratio(from: IngredientUnit, to: IngredientUnit) {
  return base(from) === base(to) ? factor(from) / factor(to) : 0;
}
// Number of usage units per stock unit. A registered conversion describes one stock unit.
export function yieldRate(i: Ingredient, u: IngredientUnit) {
  return (
    ratio(i.unit, u) ||
    (i.conversion ? i.conversion.amount * ratio(i.conversion.unit, u) : 0)
  );
}
export const rounded = (n: number) => Math.round(n * 1e9) / 1e9;
export const fmt = (n: number) => String(+n.toFixed(4));
export const cost = (i: Ingredient, n = quantity(i.quantity)) =>
  i.original > 0 && i.price > 0 ? (i.price * n) / i.original : null;
