"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import type { Tables } from "@/lib/supabase/types";
import VirtualWaiter from "@/components/VirtualWaiter";
import { formatPrice } from "@/lib/currency";
import { isMenuTheme, type MenuTheme, type MenuLayout } from "@/lib/menuTheme";

type MenuCategory = Tables<"menu_categories">;
type MenuItem = Tables<"menu_items">;

interface TableInfo {
  id: string;
  label: string;
  restaurantId: string;
  restaurantName: string;
  currency: string;
  theme: MenuTheme | null;
}

interface CartLine {
  item: MenuItem;
  quantity: number;
}

interface PlacedOrder {
  id: string;
  status: string;
  createdAt: string;
  lines: { name: string; quantity: number }[];
}

const STATUS_LABEL: Record<string, string> = {
  new: "Recibido",
  preparing: "En preparación",
  ready: "Listo",
  delivered: "Entregado",
};

export default function OrderPage() {
  const params = useParams<{ table_id: string }>();
  const tableId = params.table_id;
  const searchParams = useSearchParams();
  const previewDraft = searchParams.get("previewTheme") === "draft";

  const [table, setTable] = useState<TableInfo | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [placing, setPlacing] = useState(false);
  const [placedOrders, setPlacedOrders] = useState<PlacedOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [callingWaiter, setCallingWaiter] = useState(false);
  const [waiterCallStatus, setWaiterCallStatus] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data: tableRow } = await supabase
        .from("tables")
        .select("id, label, restaurant_id, restaurants(name, currency, menu_theme, menu_theme_draft)")
        .eq("id", tableId)
        .single();

      if (!tableRow) {
        setNotFound(true);
        return;
      }

      const restaurant = Array.isArray(tableRow.restaurants)
        ? tableRow.restaurants[0]
        : tableRow.restaurants;

      const themeCandidate = previewDraft
        ? restaurant?.menu_theme_draft ?? restaurant?.menu_theme
        : restaurant?.menu_theme;

      setTable({
        id: tableRow.id,
        label: tableRow.label,
        restaurantId: tableRow.restaurant_id,
        restaurantName: restaurant?.name ?? "",
        currency: restaurant?.currency ?? "USD",
        theme: isMenuTheme(themeCandidate) ? themeCandidate : null,
      });

      const [{ data: categoryRows }, { data: itemRows }] = await Promise.all([
        supabase
          .from("menu_categories")
          .select("*")
          .eq("restaurant_id", tableRow.restaurant_id)
          .order("sort_order", { ascending: true }),
        supabase
          .from("menu_items")
          .select("*")
          .eq("restaurant_id", tableRow.restaurant_id)
          .eq("available", true)
          .order("sort_order", { ascending: true }),
      ]);

      setCategories(categoryRows ?? []);
      setItems(itemRows ?? []);
    }

    load();
  }, [tableId, previewDraft]);

  useEffect(() => {
    if (!tableId) return;
    const channel = supabase
      .channel(`order-status-${tableId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "orders", filter: `table_id=eq.${tableId}` },
        (payload) => {
          const updated = payload.new as { id: string; status: string };
          setPlacedOrders((prev) =>
            prev.map((o) => (o.id === updated.id ? { ...o, status: updated.status } : o))
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "service_calls", filter: `table_id=eq.${tableId}` },
        (payload) => {
          const updated = payload.new as { status: string };
          setWaiterCallStatus(updated.status);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tableId]);

  const itemsByCategory = useMemo(() => {
    const map = new Map<string | null, MenuItem[]>();
    for (const item of items) {
      const key = item.category_id;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return map;
  }, [items]);

  const cartLines: CartLine[] = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([itemId, qty]) => ({
        item: items.find((it) => it.id === itemId)!,
        quantity: qty,
      }))
      .filter((l) => l.item);
  }, [cart, items]);

  const cartTotal = cartLines.reduce((sum, l) => sum + l.item.price * l.quantity, 0);
  const cartCount = cartLines.reduce((sum, l) => sum + l.quantity, 0);

  function addToCart(itemId: string) {
    setCart((prev) => ({ ...prev, [itemId]: (prev[itemId] ?? 0) + 1 }));
  }

  function decrementCart(itemId: string) {
    setCart((prev) => {
      const next = Math.max(0, (prev[itemId] ?? 0) - 1);
      return { ...prev, [itemId]: next };
    });
  }

  function addWaiterSuggestionsToCart(additions: { menu_item_id: string; quantity: number }[]) {
    setCart((prev) => {
      const next = { ...prev };
      for (const a of additions) {
        next[a.menu_item_id] = (next[a.menu_item_id] ?? 0) + a.quantity;
      }
      return next;
    });
  }

  async function confirmOrder() {
    if (!table || cartLines.length === 0) return;
    setError(null);
    setPlacing(true);
    try {
      const { data: order, error: orderError } = await supabase
        .from("orders")
        .insert({ restaurant_id: table.restaurantId, table_id: table.id, status: "new" })
        .select("id, status, created_at")
        .single();

      if (orderError || !order) throw new Error(orderError?.message ?? "No se pudo crear el pedido");

      const orderItems = cartLines.map((l) => ({
        order_id: order.id,
        menu_item_id: l.item.id,
        name: l.item.name,
        price: l.item.price,
        quantity: l.quantity,
      }));

      const { error: itemsError } = await supabase.from("order_items").insert(orderItems);
      if (itemsError) throw new Error(itemsError.message);

      setPlacedOrders((prev) => [
        {
          id: order.id,
          status: order.status,
          createdAt: order.created_at,
          lines: cartLines.map((l) => ({ name: l.item.name, quantity: l.quantity })),
        },
        ...prev,
      ]);
      setCart({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al confirmar el pedido");
    } finally {
      setPlacing(false);
    }
  }

  async function callWaiter() {
    if (!table) return;
    setCallingWaiter(true);
    setWaiterCallStatus(null);
    const { error } = await supabase
      .from("service_calls")
      .insert({ restaurant_id: table.restaurantId, table_id: table.id, status: "pending" });
    setCallingWaiter(false);
    if (!error) setWaiterCallStatus("pending");
  }

  if (notFound) {
    return (
      <div className="flex flex-1 items-center justify-center bg-white px-6 text-center">
        <p className="text-zinc-600">No encontramos esta mesa. Verifica el código QR.</p>
      </div>
    );
  }

  if (!table) return null;

  const theme = table.theme;
  const layout: MenuLayout = theme?.layout ?? "modern";

  return (
    <div
      className="mx-auto w-full max-w-lg flex-1 px-4 pb-32 pt-6"
      style={
        theme
          ? { backgroundColor: theme.background, color: theme.text, fontFamily: theme.fontFamily }
          : undefined
      }
    >
      {previewDraft && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-center text-xs text-amber-700">
          Vista previa del nuevo diseño — tus clientes todavía no ven esto hasta que lo confirmes.
        </div>
      )}

      {theme ? (
        <MenuHeader theme={theme} layout={layout} name={table.restaurantName} label={table.label} />
      ) : (
        <div className="mb-6 text-center">
          <p className="text-sm">{table.restaurantName}</p>
          <h1 className="text-xl font-semibold" style={{ color: "#18181b" }}>
            {table.label}
          </h1>
        </div>
      )}

      <button
        onClick={callWaiter}
        disabled={callingWaiter || waiterCallStatus === "pending"}
        className="mb-6 w-full rounded-lg border py-2.5 text-sm font-medium disabled:opacity-50"
        style={
          theme
            ? { borderColor: theme.secondary, color: theme.primary, backgroundColor: theme.cardBackground }
            : undefined
        }
      >
        {waiterCallStatus === "pending"
          ? "Mesero avisado, en camino..."
          : waiterCallStatus === "acknowledged"
          ? "El mesero ya viene 🙋"
          : callingWaiter
          ? "Avisando..."
          : "🙋 Llamar mesero"}
      </button>

      <VirtualWaiter restaurantId={table.restaurantId} onAddToCart={addWaiterSuggestionsToCart} />

      {placedOrders.length > 0 && (
        <div className="mb-6 flex flex-col gap-2">
          {placedOrders.map((o) => (
            <div key={o.id} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium text-zinc-900">Pedido</span>
                <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-xs text-white">
                  {STATUS_LABEL[o.status] ?? o.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                {o.lines.map((l) => `${l.quantity}x ${l.name}`).join(", ")}
              </p>
            </div>
          ))}
        </div>
      )}

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      {categories.length === 0 && items.length === 0 ? (
        <p className="text-center text-sm text-zinc-500">El menú todavía no está disponible.</p>
      ) : (
        <div className="flex flex-col gap-8">
          {categories.map((category) => {
            const catItems = itemsByCategory.get(category.id) ?? [];
            if (catItems.length === 0) return null;
            return (
              <div key={category.id}>
                <CategoryTitle theme={theme} layout={layout} name={category.name} />
                <div className="flex flex-col gap-3">
                  {catItems.map((item) => (
                    <MenuItemRow
                      key={item.id}
                      item={item}
                      currency={table.currency}
                      quantity={cart[item.id] ?? 0}
                      onAdd={() => addToCart(item.id)}
                      onRemove={() => decrementCart(item.id)}
                      theme={theme}
                      layout={layout}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {(itemsByCategory.get(null) ?? []).length > 0 && (
            <div>
              <CategoryTitle theme={theme} layout={layout} name="Otros" />
              <div className="flex flex-col gap-3">
                {(itemsByCategory.get(null) ?? []).map((item) => (
                  <MenuItemRow
                    key={item.id}
                    item={item}
                    currency={table.currency}
                    quantity={cart[item.id] ?? 0}
                    onAdd={() => addToCart(item.id)}
                    onRemove={() => decrementCart(item.id)}
                    theme={theme}
                    layout={layout}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {cartCount > 0 && (
        <div
          className="fixed inset-x-0 bottom-0 border-t border-zinc-200 bg-white p-4 shadow-lg"
          style={theme ? { backgroundColor: theme.cardBackground, borderColor: theme.secondary } : undefined}
        >
          <div className="mx-auto flex w-full max-w-lg items-center gap-3">
            <div className="flex-1 text-sm" style={theme ? { color: theme.text } : { color: "#3f3f46" }}>
              {cartCount} {cartCount === 1 ? "ítem" : "ítems"} · {formatPrice(cartTotal, table.currency)}
            </div>
            <button
              onClick={confirmOrder}
              disabled={placing}
              className="rounded-lg px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
              style={theme ? { backgroundColor: theme.primary } : { backgroundColor: "#18181b" }}
            >
              {placing ? "Enviando..." : "Confirmar pedido"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuHeader({
  theme,
  layout,
  name,
  label,
}: {
  theme: MenuTheme;
  layout: MenuLayout;
  name: string;
  label: string;
}) {
  if (layout === "elegant") {
    return (
      <div
        className="-mx-4 mb-7 rounded-b-3xl px-6 pb-8 pt-10 text-center"
        style={{ background: `linear-gradient(135deg, ${theme.primary}, ${theme.secondary})` }}
      >
        <p className="text-xs uppercase tracking-[0.25em] text-white/80">{name}</p>
        <h1 className="mt-2 text-2xl font-semibold text-white">{label}</h1>
        {theme.tagline && <p className="mt-2 text-sm italic text-white/90">{theme.tagline}</p>}
      </div>
    );
  }

  if (layout === "minimal") {
    return (
      <div className="mb-8 border-b pt-2 pb-5 text-center" style={{ borderColor: theme.secondary }}>
        <p className="text-xs uppercase tracking-[0.2em]" style={{ color: theme.secondary }}>
          {name}
        </p>
        <h1 className="mt-2 text-xl font-light" style={{ color: theme.text }}>
          {label}
        </h1>
        {theme.tagline && (
          <p className="mt-2 text-xs uppercase tracking-wide opacity-60" style={{ color: theme.text }}>
            {theme.tagline}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className="-mx-4 mb-6 px-4 pb-1 pt-4"
    >
      <div
        className="rounded-2xl px-5 py-6 text-center shadow-lg"
        style={{ backgroundColor: theme.primary }}
      >
        <p className="text-xs font-semibold uppercase tracking-wide text-white/80">{name}</p>
        <h1 className="mt-1 text-2xl font-extrabold text-white">{label}</h1>
        {theme.tagline && <p className="mt-1 text-sm text-white/90">{theme.tagline}</p>}
      </div>
    </div>
  );
}

function CategoryTitle({ theme, layout, name }: { theme: MenuTheme | null; layout: MenuLayout; name: string }) {
  if (!theme) {
    return <h2 className="mb-3 text-lg font-semibold" style={{ color: "#18181b" }}>{name}</h2>;
  }

  if (layout === "elegant") {
    return (
      <div className="mb-3 flex flex-col items-center gap-1.5">
        <h2 className="text-lg font-semibold" style={{ color: theme.primary }}>
          {name}
        </h2>
        <span className="h-px w-10" style={{ backgroundColor: theme.accent }} />
      </div>
    );
  }

  if (layout === "minimal") {
    return (
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.15em]" style={{ color: theme.secondary }}>
        {name}
      </h2>
    );
  }

  return (
    <h2
      className="mb-3 border-l-4 pl-3 text-lg font-bold"
      style={{ borderColor: theme.accent, color: theme.primary }}
    >
      {name}
    </h2>
  );
}

function MenuItemRow({
  item,
  currency,
  quantity,
  onAdd,
  onRemove,
  theme,
  layout,
}: {
  item: MenuItem;
  currency: string;
  quantity: number;
  onAdd: () => void;
  onRemove: () => void;
  theme: MenuTheme | null;
  layout: MenuLayout;
}) {
  const isMinimal = theme && layout === "minimal";
  const isElegant = theme && layout === "elegant";

  const containerClass = !theme
    ? "flex items-start justify-between gap-3 rounded-lg border p-3"
    : isMinimal
    ? "flex items-start justify-between gap-3 border-b pb-3"
    : isElegant
    ? "flex items-start justify-between gap-3 rounded-2xl border p-4 shadow-sm"
    : "flex items-start justify-between gap-3 rounded-xl p-3 shadow-md";

  const containerStyle = !theme
    ? { backgroundColor: "#ffffff", borderColor: "#e4e4e7" }
    : isMinimal
    ? { borderColor: theme.secondary, color: theme.text }
    : isElegant
    ? { backgroundColor: theme.cardBackground, borderColor: theme.secondary, color: theme.text }
    : { backgroundColor: theme.cardBackground, color: theme.text };

  return (
    <div className={containerClass} style={containerStyle}>
      <div className="flex-1">
        <p className="font-medium" style={theme ? { color: theme.text } : { color: "#18181b" }}>
          {item.name}
        </p>
        {item.description && (
          <p className="mt-0.5 text-sm opacity-80">{item.description}</p>
        )}
        {item.allergens && item.allergens.length > 0 && (
          <p className="mt-1 text-xs text-amber-600">Alérgenos: {item.allergens.join(", ")}</p>
        )}
        {theme && layout === "modern" ? (
          <span
            className="mt-1.5 inline-block rounded-full px-2 py-0.5 text-xs font-semibold text-white"
            style={{ backgroundColor: theme.accent }}
          >
            {formatPrice(item.price, currency)}
          </span>
        ) : (
          <p className="mt-1 text-sm font-medium" style={theme ? { color: theme.accent } : { color: "#18181b" }}>
            {formatPrice(item.price, currency)}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {quantity > 0 && (
          <>
            <button
              onClick={onRemove}
              className="h-7 w-7 rounded-full border text-sm hover:bg-zinc-100"
              style={theme ? { borderColor: theme.secondary, color: theme.text } : undefined}
            >
              −
            </button>
            <span className="w-4 text-center text-sm">{quantity}</span>
          </>
        )}
        <button
          onClick={onAdd}
          className="h-7 w-7 rounded-full text-sm text-white"
          style={theme ? { backgroundColor: theme.primary } : { backgroundColor: "#18181b" }}
        >
          +
        </button>
      </div>
    </div>
  );
}
