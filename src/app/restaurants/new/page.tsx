"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/useSession";

export default function NewRestaurantPage() {
  const { session, loading } = useSession();
  const router = useRouter();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && !session) {
      router.replace("/login");
    }
  }, [loading, session, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    setError(null);
    setSubmitting(true);

    const { data, error } = await supabase
      .from("restaurants")
      .insert({ name, address: address || null, owner_id: session.user.id })
      .select("id")
      .single();

    setSubmitting(false);

    if (error || !data) {
      setError(error?.message ?? "No se pudo crear el restaurante");
      return;
    }

    router.push(`/restaurants/${data.id}/scan`);
  }

  if (loading || !session) return null;

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-md flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-8 shadow-sm"
      >
        <h1 className="text-xl font-semibold text-zinc-900">Nuevo restaurante</h1>
        <p className="text-sm text-zinc-500">
          Empecemos con lo básico. Luego escanearemos tu local con fotos.
        </p>

        <label className="flex flex-col gap-1 text-sm text-zinc-700">
          Nombre del restaurante
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. La Cevichería"
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-500"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm text-zinc-700">
          Dirección (opcional)
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-500"
          />
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
        >
          {submitting ? "Creando..." : "Continuar →"}
        </button>
      </form>
    </div>
  );
}
