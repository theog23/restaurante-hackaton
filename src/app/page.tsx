"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/lib/useSession";

export default function Home() {
  const { session, loading } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (!loading && session) {
      router.replace("/dashboard");
    }
  }, [loading, session, router]);

  if (loading) return null;

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50">
      <div className="flex w-full max-w-sm flex-col items-center gap-6 px-6 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-900">
          Restaurante IA
        </h1>
        <p className="text-zinc-600">
          Mapa 3D de tu local, pedidos por QR en tiempo real y un mesero
          virtual con IA.
        </p>
        <div className="flex w-full flex-col gap-3">
          <Link
            href="/login"
            className="w-full rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-700"
          >
            Iniciar sesión
          </Link>
          <Link
            href="/signup"
            className="w-full rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-100"
          >
            Crear cuenta
          </Link>
        </div>
      </div>
    </div>
  );
}
