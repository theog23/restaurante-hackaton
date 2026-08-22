"use client";

import { useRouter, useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/useSession";
import { fileToCompressedBase64 } from "@/lib/image";

const MIN_PHOTOS = 4;
const MAX_PHOTOS = 8;

interface PhotoItem {
  file: File;
  previewUrl: string;
}

export default function ScanSpacePage() {
  const { session, loading } = useSession();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;

  const [restaurantName, setRestaurantName] = useState<string>("");
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingTableCount, setExistingTableCount] = useState<number | null>(null);

  useEffect(() => {
    if (!loading && !session) {
      router.replace("/login");
    }
  }, [loading, session, router]);

  useEffect(() => {
    supabase
      .from("restaurants")
      .select("name")
      .eq("id", restaurantId)
      .single()
      .then(({ data }) => {
        if (data) setRestaurantName(data.name);
      });
    supabase
      .from("tables")
      .select("id", { count: "exact", head: true })
      .eq("restaurant_id", restaurantId)
      .then(({ count }) => setExistingTableCount(count ?? 0));
  }, [restaurantId]);

  function handleFiles(fileList: FileList | null) {
    if (!fileList) return;
    const newItems: PhotoItem[] = Array.from(fileList).map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setPhotos((prev) => [...prev, ...newItems].slice(0, MAX_PHOTOS));
  }

  function removePhoto(index: number) {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleScan() {
    setError(null);
    setScanning(true);
    try {
      const images = await Promise.all(
        photos.map((p) => fileToCompressedBase64(p.file))
      );

      const res = await fetch("/api/scan-space", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images, restaurantName }),
      });

      const json = await res.json();

      if (!res.ok) {
        throw new Error(json.error ?? "Error al escanear el espacio");
      }

      const result = json.result as {
        perimeter: [number, number][];
        tables: {
          label: string;
          x: number;
          y: number;
          width: number;
          height: number;
          shape: "rect" | "circle";
          seats?: number;
        }[];
        wall_color?: string;
        floor_color?: string;
        table_color?: string;
        notes?: string;
      };

      const isHexColor = (c?: string): c is string => !!c && /^#[0-9a-f]{6}$/i.test(c);

      await supabase
        .from("restaurants")
        .update({
          perimeter: result.perimeter,
          scan_meta: { notes: result.notes ?? null },
          ...(isHexColor(result.wall_color) ? { wall_color: result.wall_color } : {}),
          ...(isHexColor(result.floor_color) ? { floor_color: result.floor_color } : {}),
          ...(isHexColor(result.table_color) ? { table_color: result.table_color } : {}),
        })
        .eq("id", restaurantId);

      // Never insert AI-detected tables on top of tables that already exist: their IDs are
      // baked into QR codes that may already be printed, so re-scanning only refreshes the
      // perimeter/colors and leaves existing tables untouched.
      if (result.tables?.length && !existingTableCount) {
        const rows = result.tables.map((t) => ({
          restaurant_id: restaurantId,
          label: t.label,
          pos_x: t.x,
          pos_y: t.y,
          width: t.width,
          height: t.height,
          shape: t.shape === "circle" ? "circle" : "rect",
          seats: t.seats ?? 2,
        }));
        await supabase.from("tables").insert(rows);
      }

      router.push(`/restaurants/${restaurantId}/editor`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
    } finally {
      setScanning(false);
    }
  }

  function handleSkip() {
    router.push(`/restaurants/${restaurantId}/editor`);
  }

  if (loading || !session) return null;

  const canScan = photos.length >= MIN_PHOTOS && photos.length <= MAX_PHOTOS && !scanning;

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-6 py-10">
      <h1 className="text-2xl font-semibold text-zinc-900">
        Escanea el local{restaurantName ? `: ${restaurantName}` : ""}
      </h1>
      <p className="mt-2 text-sm text-zinc-600">
        Toma o sube entre {MIN_PHOTOS} y {MAX_PHOTOS} fotos desde distintos ángulos del salón. La
        IA generará un plano estimado — podrás ajustarlo después arrastrando las mesas.
      </p>

      {!!existingTableCount && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Ya tienes {existingTableCount} mesa{existingTableCount === 1 ? "" : "s"} guardada
          {existingTableCount === 1 ? "" : "s"} (con sus códigos QR). Este escaneo solo va a
          actualizar el plano y los colores estimados del local — tus mesas no se van a duplicar
          ni a tocar.
        </p>
      )}

      <label className="mt-6 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-300 px-4 py-10 text-center hover:border-zinc-400">
        <span className="text-sm font-medium text-zinc-700">
          Tomar o subir fotos
        </span>
        <span className="text-xs text-zinc-400">
          {photos.length}/{MAX_PHOTOS} fotos
        </span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
      </label>

      {photos.length > 0 && (
        <div className="mt-4 grid grid-cols-4 gap-2">
          {photos.map((p, i) => (
            <div key={i} className="relative aspect-square overflow-hidden rounded-lg border border-zinc-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.previewUrl} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" />
              <button
                onClick={() => removePhoto(i)}
                className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-xs text-white"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      <div className="mt-6 flex flex-col gap-3">
        <button
          onClick={handleScan}
          disabled={!canScan}
          className="rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
        >
          {scanning
            ? "Analizando fotos con IA..."
            : existingTableCount
            ? `Actualizar plano y colores con IA (${photos.length}/${MIN_PHOTOS}-${MAX_PHOTOS})`
            : `Escanear con IA (${photos.length}/${MIN_PHOTOS}-${MAX_PHOTOS})`}
        </button>
        <button
          onClick={handleSkip}
          className="text-sm text-zinc-500 underline hover:text-zinc-900"
        >
          Prefiero armar el mapa manualmente
        </button>
      </div>
    </div>
  );
}
