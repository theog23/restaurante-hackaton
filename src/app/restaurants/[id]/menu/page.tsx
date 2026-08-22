"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/useSession";
import { fileToBase64, fileToCompressedBase64 } from "@/lib/image";
import { CURRENCIES } from "@/lib/currency";
import { isMenuTheme, type MenuTheme } from "@/lib/menuTheme";
import type { Tables } from "@/lib/supabase/types";

type Category = Tables<"menu_categories">;

const MAX_MENU_FILES = 8;

interface ItemDraft {
  id: string;
  category_id: string | null;
  name: string;
  description: string;
  price: number;
  ingredients: string;
  allergens: string;
  available: boolean;
}

function toDraft(row: Tables<"menu_items">): ItemDraft {
  return {
    id: row.id,
    category_id: row.category_id,
    name: row.name,
    description: row.description ?? "",
    price: row.price,
    ingredients: (row.ingredients ?? []).join(", "),
    allergens: (row.allergens ?? []).join(", "),
    available: row.available,
  };
}

function splitList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function MenuPage() {
  const { session, loading } = useSession();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;

  const [restaurantName, setRestaurantName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [about, setAbout] = useState("");
  const [activeTheme, setActiveTheme] = useState<MenuTheme | null>(null);
  const [draftTheme, setDraftTheme] = useState<MenuTheme | null>(null);
  const [designing, setDesigning] = useState(false);
  const [firstTableId, setFirstTableId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<ItemDraft[]>([]);
  const [fetching, setFetching] = useState(true);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newItemCategoryId, setNewItemCategoryId] = useState<string>("");
  const [newItemName, setNewItemName] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [menuFiles, setMenuFiles] = useState<File[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !session) router.replace("/login");
  }, [loading, session, router]);

  useEffect(() => {
    if (!session) return;

    async function load() {
      const [{ data: restaurant }, { data: categoryRows }, { data: itemRows }, { data: tableRows }] =
        await Promise.all([
          supabase
            .from("restaurants")
            .select("name, currency, about, menu_theme, menu_theme_draft")
            .eq("id", restaurantId)
            .single(),
          supabase
            .from("menu_categories")
            .select("*")
            .eq("restaurant_id", restaurantId)
            .order("sort_order", { ascending: true }),
          supabase
            .from("menu_items")
            .select("*")
            .eq("restaurant_id", restaurantId)
            .order("sort_order", { ascending: true }),
          supabase
            .from("tables")
            .select("id")
            .eq("restaurant_id", restaurantId)
            .order("created_at", { ascending: true })
            .limit(1),
        ]);

      if (restaurant) {
        setRestaurantName(restaurant.name);
        setCurrency(restaurant.currency);
        setAbout(restaurant.about ?? "");
        setActiveTheme(isMenuTheme(restaurant.menu_theme) ? restaurant.menu_theme : null);
        setDraftTheme(isMenuTheme(restaurant.menu_theme_draft) ? restaurant.menu_theme_draft : null);
      }
      setFirstTableId(tableRows && tableRows.length > 0 ? tableRows[0].id : null);
      setCategories(categoryRows ?? []);
      setItems((itemRows ?? []).map(toDraft));
      if (categoryRows && categoryRows.length > 0) {
        setNewItemCategoryId((prev) => prev || categoryRows[0].id);
      }
      setFetching(false);
    }

    load();
  }, [session, restaurantId]);

  async function handleCurrencyChange(next: string) {
    setCurrency(next);
    await supabase.from("restaurants").update({ currency: next }).eq("id", restaurantId);
  }

  async function saveAbout() {
    await supabase.from("restaurants").update({ about: about || null }).eq("id", restaurantId);
  }

  async function generateDesign() {
    setError(null);
    setDesigning(true);
    try {
      const res = await fetch("/api/design-menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Error al generar el diseño");
      setDraftTheme(json.theme);
      await supabase
        .from("restaurants")
        .update({ menu_theme_draft: json.theme })
        .eq("id", restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado al generar el diseño");
    } finally {
      setDesigning(false);
    }
  }

  async function activateDraft() {
    if (!draftTheme) return;
    setActiveTheme(draftTheme);
    await supabase
      .from("restaurants")
      .update({ menu_theme: draftTheme })
      .eq("id", restaurantId);
  }

  async function discardDraft() {
    setDraftTheme(null);
    await supabase.from("restaurants").update({ menu_theme_draft: null }).eq("id", restaurantId);
  }

  async function revertToDefault() {
    setActiveTheme(null);
    await supabase.from("restaurants").update({ menu_theme: null }).eq("id", restaurantId);
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    const { data, error } = await supabase
      .from("menu_categories")
      .insert({
        restaurant_id: restaurantId,
        name: newCategoryName.trim(),
        sort_order: categories.length,
      })
      .select("*")
      .single();
    if (error || !data) {
      setError(error?.message ?? "No se pudo crear la categoría");
      return;
    }
    setCategories((prev) => [...prev, data]);
    if (!newItemCategoryId) setNewItemCategoryId(data.id);
    setNewCategoryName("");
  }

  function handleMenuFiles(fileList: FileList | null) {
    if (!fileList) return;
    setMenuFiles((prev) => [...prev, ...Array.from(fileList)].slice(0, MAX_MENU_FILES));
    setImportSummary(null);
  }

  function removeMenuFile(index: number) {
    setMenuFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function extractMenu() {
    if (menuFiles.length === 0) return;
    setError(null);
    setImportSummary(null);
    setExtracting(true);
    try {
      const imageFiles = menuFiles.filter((f) => f.type.startsWith("image/"));
      const pdfFile = menuFiles.find((f) => f.type === "application/pdf");

      const images = await Promise.all(imageFiles.map((f) => fileToCompressedBase64(f)));
      const pdf = pdfFile ? { base64: await fileToBase64(pdfFile) } : undefined;

      const res = await fetch("/api/extract-menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images, pdf }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Error al extraer el menú");

      const result = json.result as {
        categories: {
          name: string;
          items: { name: string; description: string | null; price: number }[];
        }[];
        notes?: string;
      };

      let categoryList = categories;
      let sortCounter = items.length;
      let addedItems = 0;

      for (const cat of result.categories ?? []) {
        let category = categoryList.find((c) => c.name.toLowerCase() === cat.name.toLowerCase());
        if (!category) {
          const { data, error: catError } = await supabase
            .from("menu_categories")
            .insert({
              restaurant_id: restaurantId,
              name: cat.name,
              sort_order: categoryList.length,
            })
            .select("*")
            .single();
          if (catError || !data) continue;
          category = data;
          categoryList = [...categoryList, data];
          setCategories(categoryList);
        }

        if (cat.items?.length) {
          const rows = cat.items.map((it) => ({
            restaurant_id: restaurantId,
            category_id: category!.id,
            name: it.name,
            description: it.description,
            price: it.price ?? 0,
            sort_order: sortCounter++,
          }));
          const { data: insertedItems, error: itemsError } = await supabase
            .from("menu_items")
            .insert(rows)
            .select("*");
          if (!itemsError && insertedItems) {
            setItems((prev) => [...prev, ...insertedItems.map(toDraft)]);
            addedItems += insertedItems.length;
          }
        }
      }

      setImportSummary(
        addedItems > 0
          ? `Se importaron ${addedItems} platos en ${result.categories?.length ?? 0} categoría(s). Revisa y edita abajo — recuerda ajustar los precios en 0 si los hay.`
          : "No se detectaron platos en el material subido."
      );
      setMenuFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado al extraer el menú");
    } finally {
      setExtracting(false);
    }
  }

  async function deleteCategory(id: string) {
    await supabase.from("menu_categories").delete().eq("id", id);
    setCategories((prev) => prev.filter((c) => c.id !== id));
    setItems((prev) => prev.map((it) => (it.category_id === id ? { ...it, category_id: null } : it)));
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newItemName.trim()) return;
    const { data, error } = await supabase
      .from("menu_items")
      .insert({
        restaurant_id: restaurantId,
        category_id: newItemCategoryId || null,
        name: newItemName.trim(),
        price: Number(newItemPrice) || 0,
        sort_order: items.length,
      })
      .select("*")
      .single();
    if (error || !data) {
      setError(error?.message ?? "No se pudo crear el plato");
      return;
    }
    setItems((prev) => [...prev, toDraft(data)]);
    setNewItemName("");
    setNewItemPrice("");
  }

  function updateItemLocal(id: string, patch: Partial<ItemDraft>) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }

  async function saveItem(item: ItemDraft) {
    await supabase
      .from("menu_items")
      .update({
        category_id: item.category_id,
        name: item.name,
        description: item.description || null,
        price: item.price,
        ingredients: splitList(item.ingredients),
        allergens: splitList(item.allergens),
        available: item.available,
      })
      .eq("id", item.id);
  }

  async function deleteItem(id: string) {
    await supabase.from("menu_items").delete().eq("id", id);
    setItems((prev) => prev.filter((it) => it.id !== id));
  }

  if (loading || !session || fetching) return null;

  const uncategorized = items.filter((it) => !it.category_id);

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <Link href={`/restaurants/${restaurantId}/editor`} className="text-xs text-zinc-400 hover:text-zinc-700">
        ← {restaurantName}
      </Link>
      <div className="mt-1 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-zinc-900">Menú</h1>
        <label className="flex items-center gap-2 text-xs text-zinc-600">
          Moneda
          <select
            value={currency}
            onChange={(e) => handleCurrencyChange(e.target.value)}
            className="rounded border border-zinc-300 px-2 py-1 text-sm"
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-4">
        <p className="text-sm font-medium text-zinc-900">📷 Importar menú con IA</p>
        <p className="mt-1 text-xs text-zinc-500">
          Sube fotos o un PDF de tu carta física y la IA precarga los platos — luego los revisas y
          editas abajo.
        </p>

        <label className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-zinc-300 px-4 py-6 text-center hover:border-zinc-400">
          <span className="text-sm font-medium text-zinc-700">Tomar o subir fotos / PDF</span>
          <span className="text-xs text-zinc-400">
            {menuFiles.length}/{MAX_MENU_FILES} archivos
          </span>
          <input
            type="file"
            accept="image/*,application/pdf"
            capture="environment"
            multiple
            className="hidden"
            onChange={(e) => handleMenuFiles(e.target.files)}
          />
        </label>

        {menuFiles.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {menuFiles.map((f, i) => (
              <li
                key={i}
                className="flex items-center gap-2 rounded-full border border-zinc-300 bg-zinc-50 px-3 py-1 text-xs text-zinc-700"
              >
                {f.name}
                <button onClick={() => removeMenuFile(i)} className="text-zinc-400 hover:text-red-600">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        {importSummary && <p className="mt-3 text-sm text-emerald-600">{importSummary}</p>}

        <button
          onClick={extractMenu}
          disabled={menuFiles.length === 0 || extracting}
          className="mt-3 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
        >
          {extracting ? "Extrayendo con IA..." : "Extraer con IA"}
        </button>
      </div>

      <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-4">
        <p className="text-sm font-medium text-zinc-900">🎨 Diseñar menú visual con IA</p>
        <p className="mt-1 text-xs text-zinc-500">
          La IA elige colores, tipografía y una frase de identidad para tu menú según el estilo de
          tu restaurante, y los aplica a la página real donde tus clientes piden — el carrito, los
          pedidos y el mesero virtual siguen funcionando igual.
        </p>

        <label className="mt-3 flex flex-col gap-1 text-xs text-zinc-600">
          Cuéntanos sobre tu restaurante (estilo, ambiente, tipo de cocina, público)
          <textarea
            value={about}
            onChange={(e) => setAbout(e.target.value)}
            onBlur={saveAbout}
            placeholder='Ej. "Somos una cevichería familiar y costera, ambiente relajado y colorido, ideal para almorzar en familia frente al mar."'
            rows={3}
            className="rounded border border-zinc-300 px-2 py-2 text-sm text-zinc-900"
          />
        </label>

        <button
          onClick={generateDesign}
          disabled={designing}
          className="mt-3 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
        >
          {designing ? "Diseñando con IA..." : draftTheme ? "Regenerar diseño" : "Generar diseño de menú"}
        </button>

        {activeTheme && (
          <div className="mt-2 flex items-center gap-3">
            <p className="text-xs text-emerald-600">✓ Tienes un diseño activo aplicado a tu menú.</p>
            <button onClick={revertToDefault} className="text-xs text-red-600 hover:underline">
              Volver al diseño clásico
            </button>
          </div>
        )}

        {draftTheme && (
          <div className="mt-4 rounded-lg border border-zinc-200 p-3">
            <p className="text-xs font-medium text-zinc-700">Vista previa del diseño generado</p>
            <p className="mt-1 text-sm italic" style={{ color: draftTheme.primary }}>
              “{draftTheme.tagline}”
            </p>
            <div className="mt-2 flex gap-2">
              {[
                draftTheme.primary,
                draftTheme.secondary,
                draftTheme.accent,
                draftTheme.background,
                draftTheme.cardBackground,
              ].map((c, i) => (
                <div
                  key={i}
                  className="h-8 w-8 rounded-full border border-zinc-300"
                  style={{ backgroundColor: c }}
                  title={c}
                />
              ))}
            </div>
            <p className="mt-2 text-xs text-zinc-500" style={{ fontFamily: draftTheme.fontFamily }}>
              Tipografía: {draftTheme.fontFamily}
            </p>

            {firstTableId ? (
              <iframe
                src={`/order/${firstTableId}?previewTheme=draft`}
                title="Vista previa del menú real con el nuevo diseño"
                className="mt-3 h-[600px] w-full rounded-lg border border-zinc-200"
              />
            ) : (
              <p className="mt-3 text-xs text-zinc-400">
                Crea al menos una mesa (Fase 1) para poder previsualizar el menú real con este
                diseño.
              </p>
            )}

            <div className="mt-3 flex gap-2">
              <button
                onClick={activateDraft}
                disabled={JSON.stringify(draftTheme) === JSON.stringify(activeTheme)}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
              >
                {JSON.stringify(draftTheme) === JSON.stringify(activeTheme)
                  ? "Este diseño ya está activo ✓"
                  : "Usar este diseño"}
              </button>
              <button
                onClick={discardDraft}
                className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
              >
                Descartar
              </button>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={addCategory} className="mt-6 flex gap-2">
        <input
          value={newCategoryName}
          onChange={(e) => setNewCategoryName(e.target.value)}
          placeholder="Nueva categoría (ej. Entradas)"
          className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700"
        >
          + Categoría
        </button>
      </form>

      <form onSubmit={addItem} className="mt-4 flex flex-wrap gap-2 rounded-lg border border-zinc-200 bg-white p-3">
        <select
          value={newItemCategoryId}
          onChange={(e) => setNewItemCategoryId(e.target.value)}
          className="rounded border border-zinc-300 px-2 py-2 text-sm"
        >
          <option value="">Sin categoría</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          value={newItemName}
          onChange={(e) => setNewItemName(e.target.value)}
          placeholder="Nombre del plato"
          className="flex-1 rounded border border-zinc-300 px-2 py-2 text-sm"
        />
        <input
          value={newItemPrice}
          onChange={(e) => setNewItemPrice(e.target.value)}
          type="number"
          step="0.01"
          min="0"
          placeholder="Precio"
          className="w-24 rounded border border-zinc-300 px-2 py-2 text-sm"
        />
        <button
          type="submit"
          className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
        >
          + Plato
        </button>
      </form>

      <div className="mt-8 flex flex-col gap-8">
        {categories.map((category) => (
          <CategorySection
            key={category.id}
            category={category}
            items={items.filter((it) => it.category_id === category.id)}
            onDeleteCategory={() => deleteCategory(category.id)}
            onUpdateItem={updateItemLocal}
            onSaveItem={saveItem}
            onDeleteItem={deleteItem}
          />
        ))}

        {uncategorized.length > 0 && (
          <CategorySection
            category={null}
            items={uncategorized}
            onDeleteCategory={undefined}
            onUpdateItem={updateItemLocal}
            onSaveItem={saveItem}
            onDeleteItem={deleteItem}
          />
        )}

        {categories.length === 0 && items.length === 0 && (
          <p className="text-sm text-zinc-500">
            Todavía no hay platos. Crea una categoría y agrega tu primer plato arriba (o usa la
            Fase 4 para extraer el menú automáticamente desde una foto de tu carta).
          </p>
        )}
      </div>
    </div>
  );
}

function CategorySection({
  category,
  items,
  onDeleteCategory,
  onUpdateItem,
  onSaveItem,
  onDeleteItem,
}: {
  category: Category | null;
  items: ItemDraft[];
  onDeleteCategory?: () => void;
  onUpdateItem: (id: string, patch: Partial<ItemDraft>) => void;
  onSaveItem: (item: ItemDraft) => void;
  onDeleteItem: (id: string) => void;
}) {
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-zinc-900">{category?.name ?? "Sin categoría"}</h2>
        {onDeleteCategory && (
          <button onClick={onDeleteCategory} className="text-xs text-red-600 hover:underline">
            Eliminar categoría
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-zinc-400">Sin platos todavía.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-zinc-200 bg-white p-3"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  onSaveItem(item);
                }
              }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={item.name}
                  onChange={(e) => onUpdateItem(item.id, { name: e.target.value })}
                  className="flex-1 rounded border border-zinc-300 px-2 py-1 text-sm font-medium"
                />
                <input
                  value={item.price}
                  onChange={(e) => onUpdateItem(item.id, { price: Number(e.target.value) })}
                  type="number"
                  step="0.01"
                  min="0"
                  className="w-24 rounded border border-zinc-300 px-2 py-1 text-sm"
                />
                <label className="flex items-center gap-1 text-xs text-zinc-600">
                  <input
                    type="checkbox"
                    checked={item.available}
                    onChange={(e) => {
                      const patch = { available: e.target.checked };
                      onUpdateItem(item.id, patch);
                      onSaveItem({ ...item, ...patch });
                    }}
                  />
                  Disponible
                </label>
                <button
                  onClick={() => onDeleteItem(item.id)}
                  className="text-xs text-red-600 hover:underline"
                >
                  Eliminar
                </button>
              </div>
              <textarea
                value={item.description}
                onChange={(e) => onUpdateItem(item.id, { description: e.target.value })}
                placeholder="Descripción"
                rows={2}
                className="mt-2 w-full rounded border border-zinc-300 px-2 py-1 text-sm"
              />
              <div className="mt-2 flex gap-2">
                <input
                  value={item.ingredients}
                  onChange={(e) => onUpdateItem(item.id, { ingredients: e.target.value })}
                  placeholder="Ingredientes (separados por coma)"
                  className="flex-1 rounded border border-zinc-300 px-2 py-1 text-xs"
                />
                <input
                  value={item.allergens}
                  onChange={(e) => onUpdateItem(item.id, { allergens: e.target.value })}
                  placeholder="Alérgenos (separados por coma)"
                  className="flex-1 rounded border border-zinc-300 px-2 py-1 text-xs"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
