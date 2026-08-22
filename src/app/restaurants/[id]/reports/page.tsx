"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/useSession";
import { formatPrice } from "@/lib/currency";

interface TopItem {
  name: string;
  quantity: number;
  revenue: number;
}

export default function ReportsPage() {
  const { session, loading } = useSession();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;

  const [restaurantName, setRestaurantName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [fetching, setFetching] = useState(true);
  const [orderCount, setOrderCount] = useState(0);
  const [totalRevenue, setTotalRevenue] = useState(0);
  const [todayOrderCount, setTodayOrderCount] = useState(0);
  const [todayRevenue, setTodayRevenue] = useState(0);
  const [topItems, setTopItems] = useState<TopItem[]>([]);

  useEffect(() => {
    if (!loading && !session) router.replace("/login");
  }, [loading, session, router]);

  useEffect(() => {
    if (!session) return;

    async function load() {
      const [{ data: restaurant }, { data: orders }] = await Promise.all([
        supabase.from("restaurants").select("name, currency").eq("id", restaurantId).single(),
        supabase.from("orders").select("id, created_at").eq("restaurant_id", restaurantId),
      ]);

      if (restaurant) {
        setRestaurantName(restaurant.name);
        setCurrency(restaurant.currency);
      }

      const orderRows = orders ?? [];
      const orderIds = orderRows.map((o) => o.id);
      const createdAtByOrder = new Map(orderRows.map((o) => [o.id, o.created_at]));

      const { data: itemRows } =
        orderIds.length > 0
          ? await supabase
              .from("order_items")
              .select("order_id, name, price, quantity")
              .in("order_id", orderIds)
          : { data: [] };

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const todayOrderIds = new Set<string>();
      let revenue = 0;
      let todayRev = 0;
      const itemMap = new Map<string, TopItem>();

      for (const row of itemRows ?? []) {
        const lineTotal = row.price * row.quantity;
        revenue += lineTotal;

        const createdAt = createdAtByOrder.get(row.order_id);
        if (createdAt && new Date(createdAt) >= todayStart) {
          todayOrderIds.add(row.order_id);
          todayRev += lineTotal;
        }

        const existing = itemMap.get(row.name);
        if (existing) {
          existing.quantity += row.quantity;
          existing.revenue += lineTotal;
        } else {
          itemMap.set(row.name, { name: row.name, quantity: row.quantity, revenue: lineTotal });
        }
      }

      setOrderCount(orderIds.length);
      setTotalRevenue(revenue);
      setTodayOrderCount(todayOrderIds.size);
      setTodayRevenue(todayRev);
      setTopItems(
        Array.from(itemMap.values())
          .sort((a, b) => b.quantity - a.quantity)
          .slice(0, 8)
      );
      setFetching(false);
    }

    load();
  }, [session, restaurantId]);

  if (loading || !session || fetching) return null;

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <Link
        href={`/restaurants/${restaurantId}/editor`}
        className="text-xs text-zinc-400 hover:text-zinc-700"
      >
        ← {restaurantName}
      </Link>
      <h1 className="mt-1 text-2xl font-semibold text-zinc-900">Reportes</h1>

      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard label="Pedidos hoy" value={String(todayOrderCount)} />
        <StatCard label="Ventas hoy" value={formatPrice(todayRevenue, currency)} />
        <StatCard label="Pedidos totales" value={String(orderCount)} />
        <StatCard label="Ventas totales" value={formatPrice(totalRevenue, currency)} />
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold text-zinc-900">Platos más pedidos</h2>
      {topItems.length === 0 ? (
        <p className="text-sm text-zinc-500">Todavía no hay pedidos.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {topItems.map((item) => (
            <div
              key={item.name}
              className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3"
            >
              <div>
                <p className="font-medium text-zinc-900">{item.name}</p>
                <p className="text-xs text-zinc-500">{item.quantity} unidades vendidas</p>
              </div>
              <p className="text-sm font-medium text-zinc-900">
                {formatPrice(item.revenue, currency)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-zinc-900">{value}</p>
    </div>
  );
}
