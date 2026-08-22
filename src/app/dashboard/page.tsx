"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/useSession";
import type { Tables } from "@/lib/supabase/types";

type Restaurant = Tables<"restaurants">;

export default function DashboardPage() {
  const { session, loading } = useSession();
  const router = useRouter();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!loading && !session) {
      router.replace("/login");
    }
  }, [loading, session, router]);

  useEffect(() => {
    if (!session) return;
    supabase
      .from("restaurants")
      .select("*")
      .eq("owner_id", session.user.id)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        setRestaurants(data ?? []);
        setFetching(false);
      });
  }, [session]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (loading || !session) return null;

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-zinc-900">Tus restaurantes</h1>
        <button
          onClick={handleLogout}
          className="text-sm text-zinc-500 hover:text-zinc-900"
        >
          Cerrar sesión
        </button>
      </div>

      <Link
        href="/restaurants/new"
        className="mb-6 flex items-center justify-center rounded-lg border-2 border-dashed border-zinc-300 px-4 py-6 text-sm font-medium text-zinc-600 hover:border-zinc-400 hover:text-zinc-900"
      >
        + Nuevo restaurante
      </Link>

      {fetching ? (
        <p className="text-sm text-zinc-500">Cargando...</p>
      ) : restaurants.length === 0 ? (
        <p className="text-sm text-zinc-500">Todavía no tienes restaurantes.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {restaurants.map((r) => (
            <li key={r.id} className="rounded-lg border border-zinc-200 bg-white px-4 py-3 hover:border-zinc-300 hover:shadow-sm">
              <Link href={`/restaurants/${r.id}/editor`} className="flex items-center justify-between">
                <div>
                  <p className="font-medium text-zinc-900">{r.name}</p>
                  {r.address && <p className="text-sm text-zinc-500">{r.address}</p>}
                </div>
                <span className="text-sm text-zinc-400">Editar mapa →</span>
              </Link>
              <div className="mt-2 flex gap-4 text-xs text-zinc-500">
                <Link href={`/restaurants/${r.id}/menu`} className="hover:text-zinc-900 hover:underline">
                  Menú
                </Link>
                <Link href={`/kitchen/${r.id}`} className="hover:text-zinc-900 hover:underline">
                  Cocina
                </Link>
                <Link href={`/service/${r.id}`} className="hover:text-zinc-900 hover:underline">
                  Servicio
                </Link>
                <Link href={`/restaurants/${r.id}/reports`} className="hover:text-zinc-900 hover:underline">
                  Reportes
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
