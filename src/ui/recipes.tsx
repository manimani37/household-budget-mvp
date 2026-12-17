import { useState, useMemo } from "react";
import { Heart, Plus, ShoppingBasket, ImagePlus } from "lucide-react";
import {
  useApp,
  Field,
  Amount,
  Form,
  Select,
  Check,
  Tabs,
  Empty,
  Head,
  Stats,
  Del,
  yen,
  safeLink,
} from "./common";
import { UserRecipe, Material, CookedDish } from "@/types/domain";
import { createId } from "@/lib/repository";
import { todayIso } from "@/lib/date";
import { fmt, quantity } from "@/lib/units";
import {
  plan,
  scale,
  cancelDish,
  cook,
  Meal,
  identity,
  usable,
} from "@/lib/cooking";
import { builtins, addShopping, recommend, Suggestion } from "@/lib/recipes";
import { parseRecipe } from "@/lib/purchase";
import {
  ExternalRecipe,
  buildExternalRecipeSearchIngredients,
} from "@/lib/externalRecipes";
const blank = (): Material => ({ name: "", amount: "", unit: "個" });
function fresh(): UserRecipe {
  return {
    id: createId("recipe"),
    name: "",
    materials: [blank()],
    servings: 1,
    notes: "",
    genre: "自作",
    cookingTimeMinutes: 15,
    easeLevel: 3,
    savingLevel: 3,
    optionalIngredients: [],
    requiredIngredients: [],
    createdAt: new Date().toISOString(),
    updatedAt: "",
  };
}
function Photo({ value, on }: { value?: string; on: (s: string) => void }) {
  const { fail } = useApp();
  async function upload(f?: File) {
    if (!f) return;
    try {
      const img = await createImageBitmap(f);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 720 / Math.max(img.width, img.height));
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas
        .getContext("2d")!
        .drawImage(img, 0, 0, canvas.width, canvas.height);
      img.close();
      on(canvas.toDataURL("image/jpeg", 0.74));
    } catch {
      fail(Error("写真を開けません。別の画像を選択してください。"));
    }
  }
  return (
    <div>
      {value && <img className="preview" src={value} alt="料理" />}
      <div className="row">
        <label className="upload">
          <ImagePlus />
          料理写真
          <input
            type="file"
            accept="image/*"
            onChange={(e) => upload(e.target.files?.[0])}
          />
        </label>
        {value && <Del on={() => on("")} />}
      </div>
    </div>
  );
}
type Preview = ReturnType<typeof plan>;
function Ingredients({
  rows,
  on,
  preview,
}: {
  rows: Material[];
  on: (m: Material[]) => void;
  preview?: Preview;
}) {
  const { data } = useApp();
  return (
    <>
      {rows.map((m, j) => {
        const patch = (x: Partial<Material>) =>
          on(rows.map((v, k) => (j === k ? { ...m, ...x } : v)));
        const r = preview?.rows[j];
        return (
          <div key={j} className="block stack">
            <div className="row">
              <Field
                label="材料名"
                required
                value={m.name}
                list="stockNames"
                on={(name) => {
                  const found = data.ingredients.find(
                    (i) => i.name === name && usable(i),
                  );
                  patch({
                    name,
                    lot: "",
                    unit: found && !m.amount ? found.unit : m.unit,
                  });
                }}
              />
              <Del on={() => on(rows.filter((_, k) => k !== j))} />
            </div>
            <Amount
              label={preview ? "使用量" : "分量"}
              amount={m.amount}
              unit={m.unit}
              on={(v) => patch({ ...v, lot: v.unit ? "" : m.lot })}
            />
            <Check
              label="調味料など・在庫を減らさない"
              value={m.skip}
              on={(skip) => patch({ skip })}
            />
            {r && !m.skip && (
              <>
                <Select
                  label="使用する在庫"
                  value={m.lot ?? ""}
                  on={(lot) => patch({ lot })}
                  options={Object.fromEntries([
                    ["", "自動 · 期限が近い順"],
                    ...r.choices.map((i) => [
                      i.id,
                      [
                        i.store,
                        i.purchaseDate,
                        i.expiryDate && "期限 " + i.expiryDate,
                        fmt(quantity(i.quantity)) + i.unit,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    ]),
                  ])}
                />
                <b>
                  在庫 {fmt(r.available)}
                  {m.unit} → {fmt(Math.max(0, r.available - r.needed))}
                  {m.unit}
                </b>
                {r.parts.map((p) => (
                  <small key={p.id}>
                    {
                      data.ingredients.find((i) => i.id === p.ingredientId)
                        ?.purchaseDate
                    }
                    　{fmt(p.stockQuantityBefore!)} →{" "}
                    {fmt(p.stockQuantityAfter!)}
                    {p.stockUnit}　{yen(p.costAmount)}
                  </small>
                ))}
                {(r.short > 0 || r.invalid) && (
                  <p className="warn">
                    {r.invalid
                      ? "材料名と使用量を入力してください"
                      : fmt(r.short) + m.unit + " 不足"}
                    。量・単位・期限をご確認ください。
                  </p>
                )}
              </>
            )}
            {preview && (
              <Field
                label="材料メモ"
                value={m.note ?? ""}
                on={(note) => patch({ note })}
              />
            )}
          </div>
        );
      })}
      <datalist id="stockNames">
        {[...new Set(data.ingredients.map((i) => i.name))].map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <button
        type="button"
        className="soft"
        onClick={() => on([...rows, blank()])}
      >
        <Plus />
        材料・調味料を追加
      </button>
    </>
  );
}
export function RecipeEditor({
  recipe,
  initial,
}: {
  recipe?: UserRecipe;
  initial?: Partial<UserRecipe>;
}) {
  const { data, commit, fail } = useApp();
  const [r, set] = useState<UserRecipe>(
    () => recipe ?? { ...fresh(), ...initial },
  );
  const [raw, text] = useState("");
  const patch = (x: Partial<UserRecipe>) => set({ ...r, ...x });
  function save() {
    if (
      !r.name.trim() ||
      !r.materials.length ||
      r.materials.some(
        (m) =>
          !m.name.trim() ||
          (!m.skip && !quantity(m.amount)) ||
          (m.amount && !quantity(m.amount)),
      )
    )
      throw Error("料理名・材料・分量をご確認ください");
    const item = {
      ...r,
      requiredIngredients: r.materials
        .filter((m) => !m.skip)
        .map((m) => m.name),
      updatedAt: new Date().toISOString(),
    };
    commit(
      {
        ...data,
        userRecipes: [item, ...data.userRecipes.filter((x) => x.id !== r.id)],
      },
      "レシピを保存しました",
    );
  }
  return (
    <Form label="レシピを保存" save={save}>
      <details>
        <summary>文章から材料を取り込む</summary>
        <textarea
          value={raw}
          aria-label="レシピの文章"
          rows={6}
          placeholder={
            "餃子 2人前\n豚ひき肉 300g\nキャベツ 1/4玉\n醤油 大さじ1"
          }
          onChange={(e) => text(e.target.value)}
        />
        <button
          type="button"
          className="soft"
          onClick={() => {
            const x = parseRecipe(raw);
            if (!x.materials.length)
              return fail(Error("材料を1行ずつ入力してください"));
            patch({ ...x, name: x.name || r.name, notes: x.notes || r.notes });
          }}
        >
          分量を読み取る
        </button>
      </details>
      <Field
        label="料理名"
        required
        value={r.name}
        on={(name) => patch({ name })}
      />
      <div className="two">
        <Field
          label="基準人数"
          type="number"
          min="1"
          required
          value={r.servings || ""}
          on={(v) => patch({ servings: +v })}
        />
        <Field
          label="調理時間（分）"
          type="number"
          required
          min="1"
          value={r.cookingTimeMinutes || ""}
          on={(v) => patch({ cookingTimeMinutes: +v })}
        />
      </div>
      <Ingredients
        rows={r.materials}
        on={(materials) => patch({ materials })}
      />
      <label>
        調理手順
        <textarea
          rows={4}
          value={r.notes}
          onChange={(e) => patch({ notes: e.target.value })}
        />
      </label>
      <Photo value={r.photo} on={(photo) => patch({ photo })} />
      <Field
        label="ジャンル"
        value={r.genre}
        on={(genre) => patch({ genre })}
      />
      <Field
        label="参考URL"
        type="url"
        value={r.url ?? ""}
        on={(url) => patch({ url })}
      />
      <Check
        label="お気に入り"
        value={r.favorite}
        on={(favorite) => patch({ favorite })}
      />
      <div className="three">
        {(["rating", "easeLevel", "savingLevel"] as const).map((k, j) => (
          <Select
            key={k}
            label={["評価", "手軽さ", "節約度"][j]}
            value={String(r[k] ?? "")}
            options={["", "1", "2", "3", "4", "5"]}
            on={(v) => patch({ [k]: v ? +v : undefined })}
          />
        ))}
      </div>
      <Field
        label="次回の改善メモ"
        value={r.improvement ?? ""}
        on={(improvement) => patch({ improvement })}
      />
      <Field
        label="お好みの材料"
        value={r.optionalIngredients.join("、")}
        on={(s) => patch({ optionalIngredients: s.split(/[、,]/) })}
      />
      {recipe && (
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (confirm("レシピを削除しますか？"))
              commit(
                {
                  ...data,
                  userRecipes: data.userRecipes.filter((x) => x.id !== r.id),
                },
                "削除しました",
              );
          }}
        >
          レシピを削除
        </button>
      )}
    </Form>
  );
}
export function Cook({
  recipe,
  history,
  count,
}: {
  recipe?: UserRecipe;
  history?: CookedDish;
  count?: number;
}) {
  const { data, commit } = useApp();
  const [meal, set] = useState<Meal>(() =>
    history
      ? {
          ...history,
          materials:
            history.materials ??
            history.ingredients.map((x) => ({
              name: x.ingredientName,
              amount: String(x.usedQuantity),
              unit: x.unit,
              skip: !x.ingredientId,
              lot: x.ingredientId ?? "",
              note: x.note,
            })),
        }
      : {
          id: createId("dish"),
          name: recipe?.name ?? "",
          cookedDate: todayIso(),
          servings: count ?? recipe?.servings ?? 1,
          memo: "",
          referenceRecipeTitle: recipe?.name ?? "",
          referenceRecipeUrl: recipe?.url ?? "",
          photoUrl: "",
          recipeId: recipe?.id,
          materials: recipe
            ? scale(recipe.materials, count ?? recipe.servings, recipe.servings)
            : [blank()],
        },
  );
  const [servingsInput, setServingsInput] = useState(String(meal.servings));
  const patch = (v: Partial<Meal>) => set({ ...meal, ...v });
  const restored = history ? cancelDish(data, history.id) : data;
  const result = plan(restored, meal.materials, meal.cookedDate);
  return (
    <Form
      label={history ? "調理記録を更新" : "調理を確定"}
      save={() =>
        commit(
          () => cook(data, meal, !!history),
          "調理履歴と在庫を更新しました",
        )
      }
    >
      {!recipe && !history && (
        <Select
          label="レシピから選ぶ"
          value=""
          options={Object.fromEntries([
            ["", "自由に入力"],
            ...[...data.userRecipes, ...builtins].map((r) => [r.id, r.name]),
          ])}
          on={(id) => {
            const r = [...data.userRecipes, ...builtins].find(
              (x) => x.id === id,
            );
            if (r) setServingsInput(String(r.servings));
            if (r)
              patch({
                name: r.name,
                servings: r.servings,
                recipeId: id,
                materials: r.materials,
                referenceRecipeTitle: r.name,
                referenceRecipeUrl: r.url ?? "",
              });
          }}
        />
      )}
      <Field
        label="料理名"
        value={meal.name}
        required
        on={(name) => patch({ name })}
      />
      <div className="two">
        <Field
          label="調理日"
          type="date"
          required
          max={todayIso()}
          value={meal.cookedDate}
          on={(cookedDate) => patch({ cookedDate })}
        />
        <Field
          label="作った人数"
          type="number"
          min="1"
          required
          value={servingsInput}
          on={(v) => {
            setServingsInput(v);
            if (+v > 0)
              patch({
                servings: +v,
                materials: scale(meal.materials, +v, meal.servings),
              });
          }}
        />
      </div>
      <Ingredients
        rows={meal.materials}
        on={(materials) => patch({ materials })}
        preview={result}
      />
      <Stats
        rows={[
          ["合計原価", yen(result.total)],
          [
            "1人前",
            yen(
              result.total === null || !meal.servings
                ? null
                : result.total / meal.servings,
            ),
          ],
        ]}
      />
      {!!result.unknown.length && (
        <p className="warn">未計算分あり · {result.unknown.join("、")}</p>
      )}
      <Field label="メモ" value={meal.memo} on={(memo) => patch({ memo })} />
      <details>
        <summary>写真・参考レシピ</summary>
        <Photo value={meal.photoUrl} on={(photoUrl) => patch({ photoUrl })} />
        <Field
          label="参考レシピ"
          value={meal.referenceRecipeTitle}
          on={(referenceRecipeTitle) => patch({ referenceRecipeTitle })}
        />
        <Field
          type="url"
          label="参考URL"
          value={meal.referenceRecipeUrl}
          on={(referenceRecipeUrl) => patch({ referenceRecipeUrl })}
        />
      </details>
    </Form>
  );
}
function Favorite({ recipe: r }: { recipe: UserRecipe }) {
  const { data, commit } = useApp();
  const favorite = r.favorite || data.favorites.includes(r.id);
  return (
    <button
      aria-label="お気に入り"
      aria-pressed={!!favorite}
      className={favorite ? "danger" : ""}
      onClick={() =>
        commit(
          {
            ...data,
            userRecipes: data.userRecipes.map((x) =>
              x.id === r.id ? { ...x, favorite: !favorite } : x,
            ),
            favorites:
              r.id.startsWith("builtin-") && !favorite
                ? [...data.favorites, r.id]
                : data.favorites.filter((id) => id !== r.id),
          },
          favorite ? "お気に入りを解除しました" : "お気に入りに追加しました",
          true,
        )
      }
    >
      <Heart fill={favorite ? "currentColor" : "none"} />
    </button>
  );
}
function Detail({ recipe: r }: { recipe: UserRecipe }) {
  const { data, commit, open } = useApp();
  const [n, set] = useState(r.servings),
    [large, mode] = useState(false);
  const materials = scale(r.materials, n || r.servings, r.servings);
  const result = plan(data, materials);
  const custom = data.userRecipes.some((x) => x.id === r.id);
  return (
    <div className={"stack " + (large ? "large" : "")}>
      {r.photo && <img className="preview" src={r.photo} alt={r.name} />}
      <div className="row">
        <b>
          {r.genre} · {r.cookingTimeMinutes}分 {r.rating && "★" + r.rating}
        </b>
        <button onClick={() => mode(!large)} className="soft">
          {large ? "通常表示" : "料理モード"}
        </button>
      </div>
      <Field
        label="人数に合わせて分量を調整"
        type="number"
        min="1"
        value={n || ""}
        on={(v) => set(+v)}
      />
      {result.rows.map(({ m, short }, j) => (
        <div key={j} className="row">
          <b>{m.name}</b>
          <span>
            {m.amount ? fmt(quantity(m.amount)) + m.unit : "分量未登録"}{" "}
            {short > 0 && (
              <small className="danger">
                {fmt(short)}
                {m.unit}不足
              </small>
            )}
          </span>
        </div>
      ))}
      {!!r.optionalIngredients.length && (
        <p>お好みで {r.optionalIngredients.join("、")}</p>
      )}
      {!result.missing.length && !!result.rows.length && (
        <small>登録済みの在庫で作れます</small>
      )}
      {!!result.missing.length && (
        <button
          className="soft"
          disabled={!n || result.missing.some((x) => x.invalid)}
          onClick={() =>
            commit(
              () => addShopping(data, materials, r.id),
              "買い物リストを更新しました",
              true,
            )
          }
        >
          <ShoppingBasket />
          {result.missing.some((x) => x.invalid)
            ? "分量を確認してください"
            : "不足分をリストに追加"}
        </button>
      )}
      {r.notes && (
        <>
          <h3>作り方</h3>
          <ol>
            {r.notes.split("\n").map((s, j) => (
              <li key={j}>{s}</li>
            ))}
          </ol>
        </>
      )}
      {r.improvement && <p>次回のメモ　{r.improvement}</p>}
      {safeLink(r.url) && (
        <a href={r.url} target="_blank" rel="noreferrer">
          参考レシピを開く
        </a>
      )}
      <button
        className="soft"
        onClick={() =>
          open(
            "レシピ編集",
            custom ? (
              <RecipeEditor recipe={r} />
            ) : (
              <RecipeEditor initial={{ ...r, id: createId("recipe") }} />
            ),
          )
        }
      >
        {custom ? "編集する" : "マイレシピにコピー"}
      </button>
      <footer>
        <button
          className="primary fill"
          disabled={n <= 0}
          onClick={() => open("作った！", <Cook recipe={r} count={n} />)}
        >
          作った！
        </button>
      </footer>
    </div>
  );
}
export function RecipeCard({ item }: { item: Suggestion }) {
  const { open } = useApp();
  const { recipe: r, used, substitutes, result } = item;
  return (
    <article className="recipe">
      <div className="row">
        <button
          className="title"
          onClick={() => open(r.name, <Detail recipe={r} />)}
        >
          {r.photo ? (
            <img src={r.photo} alt="" />
          ) : (
            <span className="dishIcon">
              {r.genre === "丼" || /ご飯|丼/.test(r.name)
                ? "🍚"
                : /スープ|汁/.test(r.name)
                  ? "🥣"
                  : /餃子/.test(r.name)
                    ? "🥟"
                    : /卵|オムレツ/.test(r.name)
                      ? "🍳"
                      : "🍲"}
            </span>
          )}
          <span>
            <b>{r.name}</b>
            <small>
              {r.cookingTimeMinutes}分　
              {result.total === null
                ? "原価未計算"
                : "約" +
                  yen(result.total / r.servings) +
                  "/人" +
                  (result.unknown.length ? "（一部）" : "")}
            </small>
          </span>
        </button>
        <Favorite recipe={r} />
      </div>
      <div className="row">
        <div className="grow">
          {!!used.length && (
            <small className="green">
              使える　{used.map((x) => x.m.name).join("・")}
            </small>
          )}
          {result.missing.length ? (
            <small>
              不足　{result.missing.map((x) => x.m.name).join("・")}
            </small>
          ) : (
            <small className="green">材料がそろっています</small>
          )}
          {!!substitutes.length && (
            <small>代用候補　{substitutes.join("・")}</small>
          )}
        </div>
        <button
          className="cook"
          onClick={() => open("作った！", <Cook recipe={r} />)}
        >
          作った！
        </button>
      </div>
    </article>
  );
}

function History() {
  const { data, open, commit, fail } = useApp();
  return (
    <section>
      <Head title="調理履歴" />
      {!data.cookedDishes.length && <Empty>まだ調理の記録がありません</Empty>}
      {data.cookedDishes
        .slice()
        .sort((a, b) => b.cookedDate.localeCompare(a.cookedDate))
        .map((d) => (
          <details key={d.id}>
            <summary>
              {d.cookedDate}　{d.name} · {yen(d.totalCost)}
            </summary>
            {d.photoUrl && (
              <img src={d.photoUrl} className="preview" alt={d.name} />
            )}
            <p>
              {d.servings}人前 · 1人あたり {yen(d.costPerServing)}
            </p>
            {d.ingredients.map((i, j) => (
              <small key={j}>
                {i.ingredientName} {fmt(i.usedQuantity)}
                {i.unit}　{yen(i.costAmount)} {i.note}
              </small>
            ))}
            <p>{d.memo}</p>
            {safeLink(d.referenceRecipeUrl) && (
              <a href={d.referenceRecipeUrl} target="_blank" rel="noreferrer">
                {d.referenceRecipeTitle || "参考レシピ"}
              </a>
            )}
            <div className="row">
              <button
                className="soft"
                onClick={() => {
                  try {
                    cancelDish(data, d.id);
                    open("調理記録の編集", <Cook history={d} />);
                  } catch (e) {
                    fail(e);
                  }
                }}
              >
                編集
              </button>
              <button
                className="danger"
                onClick={() => {
                  if (confirm("使用した食材を元の在庫に戻しますか？"))
                    commit(
                      () => cancelDish(data, d.id),
                      "調理を取り消しました",
                    );
                }}
              >
                調理を取り消す
              </button>
            </div>
          </details>
        ))}
    </section>
  );
}
function External() {
  const { data, open } = useApp();
  const [result, set] = useState<ExternalRecipe[]>([]),
    [message, status] = useState("");
  async function load() {
    status("検索中…");
    try {
      const res = await fetch("/api/external-recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ingredients: buildExternalRecipeSearchIngredients(
            data.ingredients.filter((i) => usable(i)),
            data.userIngredientDictionary,
          ),
          userIngredientDictionary: data.userIngredientDictionary,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await res.json();
      if (!body.recipes?.length) throw Error();
      set(body.recipes);
      status("分量はリンク先でご確認ください");
    } catch {
      status(
        "現在、外部の候補を取得できません。手持ちのレシピをお使いください。",
      );
    }
  }
  return (
    <section>
      <button
        className="soft fill"
        disabled={message === "検索中…"}
        onClick={load}
      >
        楽天レシピからも探す
      </button>
      <small>{message}</small>
      {result.map((x) => (
        <article key={x.recipeId}>
          <a target="_blank" rel="noreferrer" href={safeLink(x.recipeUrl)}>
            {x.recipeTitle}
          </a>
          {x.foodImageUrl && (
            <img
              className="preview"
              src={safeLink(x.foodImageUrl)}
              alt={x.recipeTitle}
            />
          )}
          <small>
            {x.recipeIndication} {x.recipeCost}　{x.reason}
          </small>
          <p>使える食材　{x.usedIngredients.join("、")}</p>
          <small>要確認　{x.possibleMissingIngredients.join("、")}</small>
          <button
            onClick={() =>
              open(
                "分量を確認して保存",
                <RecipeEditor
                  initial={{
                    name: x.recipeTitle,
                    url: x.recipeUrl,
                    materials: x.recipeMaterial.map((name) => ({
                      ...blank(),
                      name,
                    })),
                  }}
                />,
              )
            }
          >
            マイレシピに追加
          </button>
        </article>
      ))}
    </section>
  );
}
export function Recipes() {
  const { data, focus, open } = useApp();
  const tabs = ["おすすめ", "マイレシピ", "お気に入り", "調理履歴"] as const;
  const [tab, select] = useState<(typeof tabs)[number]>("おすすめ"),
    [q, query] = useState(focus),
    [filter, limit] = useState("すべて");
  const items = useMemo(() => recommend(data), [data]);
  const key = identity(data);
  const exact =
    !!q &&
    items.some((x) => x.recipe.materials.some((m) => key(m.name) === key(q)));
  const results = items.filter(({ recipe: r, result, urgent, recent }) => {
    if (tab === "マイレシピ" && r.id.startsWith("builtin-")) return false;
    if (tab === "お気に入り" && !r.favorite && !data.favorites.includes(r.id))
      return false;
    if (q) {
      if (
        exact
          ? !r.materials.some((m) => key(m.name) === key(q))
          : !r.name.includes(q) && !r.materials.some((m) => m.name.includes(q))
      )
        return false;
    }
    if (tab !== "おすすめ") return true;
    switch (filter) {
      case "今ある食材だけ":
        return !result.missing.length;
      case "期限が近い":
        return urgent.length;
      case "あと1品":
        return new Set(result.missing.map((x) => key(x.m.name))).size === 1;
      case "1人300円以内":
        return (
          !result.unknown.length &&
          result.total !== null &&
          result.total / r.servings <= 300
        );
      case "15分以内":
        return r.cookingTimeMinutes <= 15;
      case "簡単料理":
        return r.easeLevel >= 4;
      case "最近作っていない":
        return !recent;
      default:
        return true;
    }
  });
  return (
    <div className="stack">
      <Tabs
        names={tabs}
        value={tab}
        on={(v) => {
          select(v);
          query("");
        }}
      />
      {tab === "調理履歴" ? (
        <History />
      ) : (
        <>
          <div className="row">
            <input
              aria-label="料理名・食材名"
              placeholder="料理名・使いたい食材"
              type="search"
              value={q}
              onChange={(e) => query(e.target.value)}
            />
            <button
              className="primary"
              onClick={() => open("レシピ追加", <RecipeEditor />)}
            >
              <Plus />
              追加
            </button>
          </div>
          {tab === "おすすめ" && (
            <Select
              label="条件を絞り込む"
              value={filter}
              on={limit}
              options={[
                "すべて",
                "今ある食材だけ",
                "期限が近い",
                "あと1品",
                "1人300円以内",
                "15分以内",
                "簡単料理",
                "最近作っていない",
              ]}
            />
          )}
          <div className="cards">
            {results.map((x) => (
              <RecipeCard key={x.recipe.id} item={x} />
            ))}
          </div>
          {!results.length && <Empty>該当するレシピがありません</Empty>}
          {tab === "おすすめ" && <External />}
        </>
      )}
    </div>
  );
}
