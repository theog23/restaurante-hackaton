"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/useSession";
import type { Tables } from "@/lib/supabase/types";

type Category = Tables<"menu_categories">;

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
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<ItemDraft[]>([]);
  const [fetching, setFetching] = useState(true);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newItemCategoryId, setNewItemCategoryId] = useState<string>("");
  const [newItemName, setNewItemName] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !session) router.replace("/login");
  }, [loading, session, router]);

  useEffect(() => {
    if (!session) return;

    async function load() {
      const [{ data: restaurant }, { data: categoryRows }, { data: itemRows }] = await Promise.all([
        supabase.from("restaurants").select("name").eq("id", restaurantId).single(),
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
      ]);

      if (restaurant) setRestaurantName(restaurant.name);
      setCategories(categoryRows ?? []);
      setItems((itemRows ?? []).map(toDraft));
      if (categoryRows && categoryRows.length > 0) {
        setNewItemCategoryId((prev) => prev || categoryRows[0].id);
      }
      setFetching(false);
    }

    load();
  }, [session, restaurantId]);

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
      <h1 className="mt-1 text-2xl font-semibold text-zinc-900">Menú</h1>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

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
