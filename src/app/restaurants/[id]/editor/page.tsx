"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useSession } from "@/lib/useSession";
import TopDownEditor, { type TableShape } from "@/components/TopDownEditor";
import Scene3D from "@/components/Scene3D";
import TableQRCode from "@/components/TableQRCode";

const DEFAULT_PERIMETER: [number, number][] = [
  [5, 5],
  [95, 5],
  [95, 95],
  [5, 95],
];

interface TableDraft extends TableShape {
  seats: number;
  isNew: boolean;
}

let tempCounter = 0;
function newTempId() {
  tempCounter += 1;
  return `temp-${Date.now()}-${tempCounter}`;
}

export default function EditorPage() {
  const { session, loading } = useSession();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;

  const [restaurantName, setRestaurantName] = useState("");
  const [perimeter, setPerimeter] = useState<[number, number][]>(DEFAULT_PERIMETER);
  const [wallColor, setWallColor] = useState("#a1a1aa");
  const [floorColor, setFloorColor] = useState("#e4e4e7");
  const [tableColor, setTableColor] = useState("#6366f1");
  const [tables, setTables] = useState<TableDraft[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [fetching, setFetching] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !session) {
      router.replace("/login");
    }
  }, [loading, session, router]);

  useEffect(() => {
    if (!session) return;

    async function load() {
      const { data: restaurant } = await supabase
        .from("restaurants")
        .select("name, perimeter, wall_color, floor_color, table_color")
        .eq("id", restaurantId)
        .single();

      if (restaurant) {
        setRestaurantName(restaurant.name);
        const p = restaurant.perimeter as [number, number][] | null;
        if (Array.isArray(p) && p.length >= 3) {
          setPerimeter(p);
        }
        setWallColor(restaurant.wall_color);
        setFloorColor(restaurant.floor_color);
        setTableColor(restaurant.table_color);
      }

      const { data: tableRows } = await supabase
        .from("tables")
        .select("*")
        .eq("restaurant_id", restaurantId)
        .order("created_at", { ascending: true });

      setTables(
        (tableRows ?? []).map((t) => ({
          id: t.id,
          label: t.label,
          pos_x: t.pos_x,
          pos_y: t.pos_y,
          width: t.width,
          height: t.height,
          shape: t.shape === "circle" ? "circle" : "rect",
          rotation: t.rotation,
          seats: t.seats ?? 2,
          isNew: false,
        }))
      );

      setFetching(false);
    }

    load();
  }, [session, restaurantId]);

  async function handleColorChange(
    field: "wall_color" | "floor_color" | "table_color",
    value: string
  ) {
    if (field === "wall_color") {
      setWallColor(value);
      await supabase.from("restaurants").update({ wall_color: value }).eq("id", restaurantId);
    } else if (field === "floor_color") {
      setFloorColor(value);
      await supabase.from("restaurants").update({ floor_color: value }).eq("id", restaurantId);
    } else {
      setTableColor(value);
      await supabase.from("restaurants").update({ table_color: value }).eq("id", restaurantId);
    }
  }

  function handleMove(id: string, pos_x: number, pos_y: number) {
    setSaved(false);
    setTables((prev) => prev.map((t) => (t.id === id ? { ...t, pos_x, pos_y } : t)));
  }

  function updateSelected(patch: Partial<TableDraft>) {
    if (selectedIds.length !== 1) return;
    const id = selectedIds[0];
    setSaved(false);
    setTables((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }

  function addTable() {
    const id = newTempId();
    setSaved(false);
    setTables((prev) => [
      ...prev,
      {
        id,
        label: `Mesa ${prev.length + 1}`,
        pos_x: 50,
        pos_y: 50,
        width: 10,
        height: 10,
        shape: "rect",
        rotation: 0,
        seats: 2,
        isNew: true,
      },
    ]);
    setSelectedIds([id]);
  }

  async function removeSelected() {
    if (selectedIds.length === 0) return;
    const idsToDelete = tables
      .filter((t) => selectedIds.includes(t.id) && !t.isNew)
      .map((t) => t.id);
    if (idsToDelete.length > 0) {
      await supabase.from("tables").delete().in("id", idsToDelete);
    }
    setTables((prev) => prev.filter((t) => !selectedIds.includes(t.id)));
    setSelectedIds([]);
  }

  async function handleSave() {
    setError(null);
    setSaving(true);
    try {
      const updated: TableDraft[] = [];

      for (const t of tables) {
        if (t.isNew) {
          const { data, error } = await supabase
            .from("tables")
            .insert({
              restaurant_id: restaurantId,
              label: t.label,
              pos_x: t.pos_x,
              pos_y: t.pos_y,
              width: t.width,
              height: t.height,
              shape: t.shape,
              rotation: t.rotation,
              seats: t.seats,
            })
            .select("id")
            .single();
          if (error || !data) throw new Error(error?.message ?? "No se pudo guardar la mesa");
          updated.push({ ...t, id: data.id, isNew: false });
        } else {
          const { error } = await supabase
            .from("tables")
            .update({
              label: t.label,
              pos_x: t.pos_x,
              pos_y: t.pos_y,
              width: t.width,
              height: t.height,
              shape: t.shape,
              rotation: t.rotation,
              seats: t.seats,
            })
            .eq("id", t.id);
          if (error) throw new Error(error.message);
          updated.push(t);
        }
      }

      await supabase.from("restaurants").update({ perimeter }).eq("id", restaurantId);

      setTables(updated);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !session || fetching) return null;

  const selected =
    selectedIds.length === 1 ? tables.find((t) => t.id === selectedIds[0]) ?? null : null;

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <Link href="/dashboard" className="text-xs text-zinc-400 hover:text-zinc-700">
            ← Tus restaurantes
          </Link>
          <h1 className="text-2xl font-semibold text-zinc-900">{restaurantName}</h1>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href={`/restaurants/${restaurantId}/menu`}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
          >
            Menú
          </Link>
          <Link
            href={`/kitchen/${restaurantId}`}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
          >
            Cocina
          </Link>
          <Link
            href={`/service/${restaurantId}`}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
          >
            Servicio
          </Link>
          <Link
            href={`/restaurants/${restaurantId}/reports`}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
          >
            Reportes
          </Link>
          {saved && <span className="text-sm text-emerald-600">Guardado ✓</span>}
          <button
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
          >
            {saving ? "Guardando..." : "Guardar cambios"}
          </button>
        </div>
      </div>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1fr_260px]">
        <div>
          <p className="mb-2 text-sm font-medium text-zinc-700">
            Vista 2D (arrastra las mesas — Ctrl/Shift + clic para seleccionar varias)
          </p>
          <TopDownEditor
            perimeter={perimeter}
            tables={tables}
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            onMove={handleMove}
          />
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-zinc-700">Vista 3D</p>
          <div className="aspect-square w-full overflow-hidden rounded-lg border border-zinc-200">
            <Scene3D
              perimeter={perimeter}
              tables={tables}
              selectedIds={selectedIds}
              wallColor={wallColor}
              floorColor={floorColor}
              tableColor={tableColor}
            />
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <button
            onClick={addTable}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
          >
            + Agregar mesa
          </button>

          <div className="rounded-lg border border-zinc-200 bg-white p-3">
            <p className="mb-2 text-xs font-medium text-zinc-700">
              Colores del local (estimados por IA al escanear — ajústalos si hace falta)
            </p>
            <div className="flex flex-col gap-2">
              <label className="flex items-center justify-between text-xs text-zinc-600">
                Paredes
                <input
                  type="color"
                  value={wallColor}
                  onChange={(e) => handleColorChange("wall_color", e.target.value)}
                  className="h-6 w-10 cursor-pointer rounded border border-zinc-300"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-600">
                Piso
                <input
                  type="color"
                  value={floorColor}
                  onChange={(e) => handleColorChange("floor_color", e.target.value)}
                  className="h-6 w-10 cursor-pointer rounded border border-zinc-300"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-600">
                Mesas
                <input
                  type="color"
                  value={tableColor}
                  onChange={(e) => handleColorChange("table_color", e.target.value)}
                  className="h-6 w-10 cursor-pointer rounded border border-zinc-300"
                />
              </label>
            </div>
          </div>

          {selected ? (
            <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-4">
              <label className="flex flex-col gap-1 text-xs text-zinc-600">
                Nombre
                <input
                  value={selected.label}
                  onChange={(e) => updateSelected({ label: e.target.value })}
                  className="rounded border border-zinc-300 px-2 py-1 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-zinc-600">
                Forma
                <select
                  value={selected.shape}
                  onChange={(e) => updateSelected({ shape: e.target.value as "rect" | "circle" })}
                  className="rounded border border-zinc-300 px-2 py-1 text-sm"
                >
                  <option value="rect">Rectangular</option>
                  <option value="circle">Circular</option>
                </select>
              </label>
              <div className="flex gap-2">
                <label className="flex flex-1 flex-col gap-1 text-xs text-zinc-600">
                  Ancho
                  <input
                    type="number"
                    min={4}
                    max={40}
                    value={selected.width}
                    onChange={(e) => updateSelected({ width: Number(e.target.value) })}
                    className="rounded border border-zinc-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="flex flex-1 flex-col gap-1 text-xs text-zinc-600">
                  Alto
                  <input
                    type="number"
                    min={4}
                    max={40}
                    value={selected.height}
                    onChange={(e) => updateSelected({ height: Number(e.target.value) })}
                    className="rounded border border-zinc-300 px-2 py-1 text-sm"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-xs text-zinc-600">
                Comensales
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={selected.seats}
                  onChange={(e) => updateSelected({ seats: Number(e.target.value) })}
                  className="rounded border border-zinc-300 px-2 py-1 text-sm"
                />
              </label>
              <button
                onClick={removeSelected}
                className="text-xs font-medium text-red-600 hover:underline"
              >
                Eliminar mesa
              </button>
            </div>
          ) : selectedIds.length > 1 ? (
            <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-4">
              <p className="text-sm font-medium text-zinc-900">
                {selectedIds.length} mesas seleccionadas
              </p>
              <p className="text-xs text-zinc-500">
                Arrástralas juntas en la vista 2D. Haz clic en una sola mesa para editar sus
                propiedades individuales.
              </p>
              <button
                onClick={removeSelected}
                className="text-xs font-medium text-red-600 hover:underline"
              >
                Eliminar mesas seleccionadas
              </button>
            </div>
          ) : (
            <p className="text-xs text-zinc-400">
              Selecciona una mesa para editar sus propiedades.
            </p>
          )}
        </div>
      </div>

      {tables.some((t) => !t.isNew) && (
        <div className="mt-10">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900">Códigos QR de las mesas</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {tables
              .filter((t) => !t.isNew)
              .map((t) => (
                <TableQRCode key={t.id} tableId={t.id} label={t.label} />
              ))}
          </div>
          {tables.some((t) => t.isNew) && (
            <p className="mt-3 text-xs text-zinc-400">
              Las mesas nuevas que aún no has guardado no tienen QR todavía — guarda los cambios
              para generarlo.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
