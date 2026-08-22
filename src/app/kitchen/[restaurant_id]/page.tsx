"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { playNotificationSound } from "@/lib/sound";

interface OrderItemLine {
  id: string;
  name: string;
  quantity: number;
}

interface KitchenOrder {
  id: string;
  status: string;
  tableLabel: string;
  createdAt: string;
  items: OrderItemLine[];
}

const COLUMNS: { status: string; title: string; next: string | null; nextLabel: string }[] = [
  { status: "new", title: "Nuevo", next: "preparing", nextLabel: "Empezar preparación" },
  { status: "preparing", title: "En preparación", next: "ready", nextLabel: "Marcar listo" },
  { status: "ready", title: "Listo", next: "delivered", nextLabel: "Marcar entregado" },
  { status: "delivered", title: "Entregado", next: null, nextLabel: "" },
];

export default function KitchenPage() {
  const params = useParams<{ restaurant_id: string }>();
  const restaurantId = params.restaurant_id;

  const [restaurantName, setRestaurantName] = useState("");
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    async function load() {
      const [{ data: restaurant }, { data: orderRows }] = await Promise.all([
        supabase.from("restaurants").select("name").eq("id", restaurantId).single(),
        supabase
          .from("orders")
          .select("id, status, created_at, tables(label), order_items(id, name, quantity)")
          .eq("restaurant_id", restaurantId)
          .order("created_at", { ascending: false })
          .limit(80),
      ]);

      if (restaurant) setRestaurantName(restaurant.name);
      setOrders((orderRows ?? []).map(mapOrderRow));
    }
    load();
  }, [restaurantId]);

  useEffect(() => {
    const channel = supabase
      .channel(`kitchen-${restaurantId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "orders", filter: `restaurant_id=eq.${restaurantId}` },
        async (payload) => {
          const orderId = (payload.new as { id: string }).id;
          const { data } = await supabase
            .from("orders")
            .select("id, status, created_at, tables(label), order_items(id, name, quantity)")
            .eq("id", orderId)
            .single();
          if (data) {
            setOrders((prev) => [mapOrderRow(data), ...prev]);
            if (soundEnabledRef.current) playNotificationSound();
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "orders", filter: `restaurant_id=eq.${restaurantId}` },
        (payload) => {
          const updated = payload.new as { id: string; status: string };
          setOrders((prev) =>
            prev.map((o) => (o.id === updated.id ? { ...o, status: updated.status } : o))
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [restaurantId]);

  async function advance(order: KitchenOrder, nextStatus: string) {
    setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o)));
    await supabase.from("orders").update({ status: nextStatus }).eq("id", order.id);
  }

  return (
    <div className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-zinc-900">
          Cocina{restaurantName ? ` — ${restaurantName}` : ""}
        </h1>
        <button
          onClick={() => setSoundEnabled((v) => !v)}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
        >
          {soundEnabled ? "🔔 Sonido activado" : "🔕 Sonido silenciado"}
        </button>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-4">
        {COLUMNS.map((col) => {
          const colOrders = orders.filter((o) => o.status === col.status);
          return (
            <div key={col.status} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <h2 className="mb-3 text-sm font-semibold text-zinc-700">
                {col.title} ({colOrders.length})
              </h2>
              <div className="flex flex-col gap-3">
                {colOrders.map((order) => (
                  <div key={order.id} className="rounded-lg border border-zinc-200 bg-white p-3 shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-zinc-900">{order.tableLabel}</span>
                      <span className="text-xs text-zinc-400">
                        {new Date(order.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <ul className="mt-2 text-sm text-zinc-700">
                      {order.items.map((it) => (
                        <li key={it.id}>
                          {it.quantity}x {it.name}
                        </li>
                      ))}
                    </ul>
                    {col.next && (
                      <button
                        onClick={() => advance(order, col.next!)}
                        className="mt-3 w-full rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700"
                      >
                        {col.nextLabel}
                      </button>
                    )}
                  </div>
                ))}
                {colOrders.length === 0 && <p className="text-xs text-zinc-400">Sin pedidos.</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function mapOrderRow(row: {
  id: string;
  status: string;
  created_at: string;
  tables: { label: string }[] | { label: string } | null;
  order_items: { id: string; name: string; quantity: number }[] | null;
}): KitchenOrder {
  const table = Array.isArray(row.tables) ? row.tables[0] : row.tables;
  return {
    id: row.id,
    status: row.status,
    tableLabel: table?.label ?? "Mesa",
    createdAt: row.created_at,
    items: row.order_items ?? [],
  };
}
