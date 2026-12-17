import {
  createContext,
  useContext,
  useEffect,
  useRef,
  ReactNode,
  InputHTMLAttributes,
} from "react";
import { X, Trash2 } from "lucide-react";
import {
  HouseholdData,
  Material,
  ingredientUnitOptions,
  IngredientUnit,
  Ingredient,
  expiryTypeLabels,
} from "@/types/domain";
import { formatYen, daysUntil } from "@/lib/date";

export type Data = HouseholdData;
export type Screen =
  "ホーム" | "家計簿" | "冷蔵庫" | "レシピ帳" | "設定" | "買い物リスト";
export type Commit = (
  next: Data | (() => Data),
  message?: string,
  stay?: boolean,
) => boolean;
export const App = createContext<{
  data: Data;
  commit: Commit;
  go: (name: Screen, focus?: string) => void;
  open: (title: string, content: ReactNode) => void;
  close: () => void;
  fail: (error: unknown) => void;
  focus: string;
}>(null!);
export function useApp() {
  return useContext(App);
}
export const yen = (v: number | null) => (v === null ? "未計算" : formatYen(v));
export function Dialog({
  title,
  children,
  notice,
}: {
  title: string;
  children: ReactNode;
  notice: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { close } = useApp();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog aria-label={title} ref={ref} onCancel={close}>
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          <button onClick={close} aria-label="閉じる">
            <X />
          </button>
        </header>
        {children}
        {notice}
      </div>
    </dialog>
  );
}
export function Field({
  label,
  value,
  on,
  ...rest
}: { label: string; value: string | number; on: (s: string) => void } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "onChange"
>) {
  return (
    <label>
      {label}
      <input {...rest} value={value} onChange={(e) => on(e.target.value)} />
    </label>
  );
}
export function Select<T extends string>({
  label,
  value,
  options,
  on,
}: {
  label: string;
  value: T;
  options: readonly T[] | Record<T, string>;
  on: (x: T) => void;
}) {
  const list = Array.isArray(options)
    ? options.map((v) => [v, v])
    : Object.entries(options);
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => on(e.target.value as T)}
      >
        {list.map(([k, v]) => (
          <option key={k} value={k}>
            {v as string}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Check({
  label,
  value,
  on,
}: {
  label: string;
  value?: boolean;
  on: (v: boolean) => void;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={!!value}
        onChange={(e) => on(e.target.checked)}
      />
      {label}
    </label>
  );
}
export function Amount({
  amount,
  unit,
  on,
  label = "分量",
}: {
  amount: string;
  unit: IngredientUnit;
  on: (x: Partial<Material>) => void;
  label?: string;
}) {
  return (
    <div className="two">
      <Field
        label={label}
        value={amount}
        placeholder="例 1/2"
        on={(amount) => on({ amount })}
      />
      <Select
        label="単位"
        value={unit}
        options={ingredientUnitOptions}
        on={(unit) => on({ unit })}
      />
    </div>
  );
}
export function Form({
  save,
  children,
  label = "保存する",
}: {
  save: () => unknown;
  children: ReactNode;
  label?: string;
}) {
  const { fail } = useApp();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          save();
        } catch (e) {
          fail(e);
        }
      }}
    >
      {children}
      <footer>
        <button type="submit" className="primary fill">
          {label}
        </button>
      </footer>
    </form>
  );
}
export function Tabs<T extends string>({
  names,
  value,
  on,
}: {
  names: readonly T[];
  value: T;
  on: (x: T) => void;
}) {
  return (
    <div className="tabs">
      {names.map((x) => (
        <button key={x} aria-pressed={value === x} onClick={() => on(x)}>
          {x}
        </button>
      ))}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Del({
  on,
  label = "削除",
}: {
  on: () => void;
  label?: string;
}) {
  return (
    <button type="button" className="danger" onClick={on} aria-label={label}>
      <Trash2 size={18} />
    </button>
  );
}
export function Head({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="row head">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
export function Bar({ n, total }: { n: number; total: number }) {
  const v = total ? Math.max(0, n / total) : 0;
  return (
    <div className={"bar " + (v > 1 ? "over" : "")}>
      <i style={{ width: Math.min(100, v * 100) + "%" }} />
    </div>
  );
}
export function Stats({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="stats">
      {rows.map(([label, value]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function Expiry({ i }: { i: Ingredient }) {
  if (!i.expiryDate) return <small>期限未登録</small>;
  const n = daysUntil(i.expiryDate);
  return (
    <span
      className={
        "tag " +
        (n < 0
          ? "red"
          : n <= 1
            ? "orange"
            : n <= 3
              ? "yellow"
              : n <= 5
                ? "sand"
                : "")
      }
    >
      {i.estimated ? "目安" : expiryTypeLabels[i.expiryType].slice(0, 2)} ·{" "}
      {n < 0
        ? "期限切れ " + -n + "日"
        : n === 0
          ? "今日"
          : n === 1
            ? "明日"
            : "あと" + n + "日"}
    </span>
  );
}
export function safeLink(url = "") {
  return /^https?:\/\//i.test(url) ? url : undefined;
}
export function Stores() {
  const { data } = useApp();
  return (
    <datalist id="stores">
      {[
        ...new Set(
          [...data.transactions, ...data.ingredients]
            .map((x) => x.store)
            .filter(Boolean),
        ),
      ].map((s) => (
        <option key={s} value={s} />
      ))}
    </datalist>
  );
}
