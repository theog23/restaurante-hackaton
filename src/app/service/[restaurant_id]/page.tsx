"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { playNotificationSound } from "@/lib/sound";

interface ServiceCall {
  id: string;
  status: string;
  tableLabel: string;
  createdAt: string;
}

const STATUS_STYLE: Record<string, string> = {
  pending: "border-red-300 bg-red-50",
  acknowledged: "border-amber-300 bg-amber-50",
  resolved: "border-zinc-200 bg-zinc-50 opacity-60",
};

export default function ServicePage() {
  const params = useParams<{ restaurant_id: string }>();
  const restaurantId = params.restaurant_id;

  const [restaurantName, setRestaurantName] = useState("");
  const [calls, setCalls] = useState<ServiceCall[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    async function load() {
      const [{ data: restaurant }, { data: callRows }] = await Promise.all([
        supabase.from("restaurants").select("name").eq("id", restaurantId).single(),
        supabase
          .from("service_calls")
          .select("id, status, created_at, tables(label)")
          .eq("restaurant_id", restaurantId)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);
      if (restaurant) setRestaurantName(restaurant.name);
      setCalls((callRows ?? []).map(mapCallRow));
    }
    load();
  }, [restaurantId]);

  useEffect(() => {
    const channel = supabase
      .channel(`service-${restaurantId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "service_calls", filter: `restaurant_id=eq.${restaurantId}` },
        async (payload) => {
          const callId = (payload.new as { id: string }).id;
          const { data } = await supabase
            .from("service_calls")
            .select("id, status, created_at, tables(label)")
            .eq("id", callId)
            .single();
          if (data) {
            setCalls((prev) => [mapCallRow(data), ...prev]);
            if (soundEnabledRef.current) playNotificationSound();
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "service_calls", filter: `restaurant_id=eq.${restaurantId}` },
        (payload) => {
          const updated = payload.new as { id: string; status: string };
          setCalls((prev) =>
            prev.map((c) => (c.id === updated.id ? { ...c, status: updated.status } : c))
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [restaurantId]);

  async function setStatus(call: ServiceCall, status: string) {
    setCalls((prev) => prev.map((c) => (c.id === call.id ? { ...c, status } : c)));
    await supabase.from("service_calls").update({ status }).eq("id", call.id);
  }

  const pendingCount = calls.filter((c) => c.status !== "resolved").length;

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-zinc-900">
          Servicio{restaurantName ? ` — ${restaurantName}` : ""}
        </h1>
        <button
          onClick={() => setSoundEnabled((v) => !v)}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
        >
          {soundEnabled ? "🔔 Sonido activado" : "🔕 Sonido silenciado"}
        </button>
      </div>
      <p className="mt-1 text-sm text-zinc-500">
        {pendingCount > 0 ? `${pendingCount} llamada(s) por atender` : "Sin llamadas pendientes"}
      </p>

      <div className="mt-6 flex flex-col gap-3">
        {calls.length === 0 && <p className="text-sm text-zinc-400">Todavía no hay llamadas.</p>}
        {calls.map((call) => (
          <div
            key={call.id}
            className={`flex items-center justify-between rounded-lg border p-4 ${STATUS_STYLE[call.status] ?? ""}`}
          >
            <div>
              <p className="font-medium text-zinc-900">{call.tableLabel}</p>
              <p className="text-xs text-zinc-500">
                {new Date(call.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                {" · "}
                {call.status === "pending"
                  ? "Pendiente"
                  : call.status === "acknowledged"
                  ? "Atendiendo"
                  : "Resuelto"}
              </p>
            </div>
            <div className="flex gap-2">
              {call.status === "pending" && (
                <button
                  onClick={() => setStatus(call, "acknowledged")}
                  className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700"
                >
                  Voy en camino
                </button>
              )}
              {call.status !== "resolved" && (
                <button
                  onClick={() => setStatus(call, "resolved")}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
                >
                  Resolver
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function mapCallRow(row: {
  id: string;
  status: string;
  created_at: string;
  tables: { label: string }[] | { label: string } | null;
}): ServiceCall {
  const table = Array.isArray(row.tables) ? row.tables[0] : row.tables;
  return {
    id: row.id,
    status: row.status,
    tableLabel: table?.label ?? "Mesa",
    createdAt: row.created_at,
  };
}
