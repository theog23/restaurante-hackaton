import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { Database } from "@/lib/supabase/types";
import { formatPrice } from "@/lib/currency";

export const runtime = "nodejs";
export const maxDuration = 60;

interface DesignRequestBody {
  restaurantId: string;
}

interface MenuItemRow {
  name: string;
  description: string | null;
  price: number;
  category_id: string | null;
}

interface CategoryRow {
  id: string;
  name: string;
  sort_order: number;
}

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY no está configurada en el servidor." },
      { status: 500 }
    );
  }

  let body: DesignRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const { restaurantId } = body;
  if (!restaurantId) {
    return NextResponse.json({ error: "Falta restaurantId" }, { status: 400 });
  }

  const supabase = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const [{ data: restaurant }, { data: categories }, { data: items }] = await Promise.all([
    supabase.from("restaurants").select("name, about, currency").eq("id", restaurantId).single(),
    supabase
      .from("menu_categories")
      .select("id, name, sort_order")
      .eq("restaurant_id", restaurantId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("menu_items")
      .select("name, description, price, category_id")
      .eq("restaurant_id", restaurantId)
      .eq("available", true),
  ]);

  if (!restaurant) {
    return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
  }

  const currency = restaurant.currency ?? "USD";
  const categoryRows = (categories ?? []) as CategoryRow[];
  const itemRows = (items ?? []) as MenuItemRow[];

  if (itemRows.length === 0) {
    return NextResponse.json(
      { error: "Agrega al menos un plato al menú antes de generar el diseño." },
      { status: 400 }
    );
  }

  const menuData = categoryRows
    .map((cat) => ({
      category: cat.name,
      items: itemRows
        .filter((it) => it.category_id === cat.id)
        .map((it) => ({
          name: it.name,
          description: it.description,
          price: formatPrice(it.price, currency),
        })),
    }))
    .filter((cat) => cat.items.length > 0);

  const uncategorized = itemRows
    .filter((it) => !it.category_id)
    .map((it) => ({
      name: it.name,
      description: it.description,
      price: formatPrice(it.price, currency),
    }));
  if (uncategorized.length > 0) {
    menuData.push({ category: "Otros", items: uncategorized });
  }

  const systemPrompt = `Eres un diseñador gráfico especializado en cartas/menús de restaurantes. Genera un documento HTML completo y autocontenido que sea un menú visualmente atractivo, listo para imprimir o mostrar en pantalla.

Contexto del restaurante "${restaurant.name}" (dado por el dueño, úsalo para decidir el estilo visual — paleta de colores, tipografía, tono, elementos decorativos):
"${restaurant.about?.trim() || "El dueño no dio contexto adicional; usa un estilo cálido y elegante genérico de restaurante."}"

Reglas de contenido:
- Incluye TODOS los platos y categorías exactamente como aparecen en el JSON de abajo, con sus nombres, descripciones y precios reales tal cual. No inventes platos nuevos, no cambies precios, no omitas ninguno.
- Si una categoría no tiene descripción de plato, está bien mostrar solo el nombre y el precio.

Reglas técnicas (muy importantes):
- Responde ÚNICAMENTE con el HTML completo, empezando en "<!DOCTYPE html>" y terminando en "</html>". Sin explicaciones antes o después, sin markdown, sin bloques de código.
- Todo el CSS va inline en un <style> dentro de <head>. NO uses <link> a hojas de estilo externas, NO uses @import de Google Fonts ni ninguna fuente externa — usa únicamente fuentes de sistema (ej. Georgia, "Times New Roman", Helvetica, Arial, "Trebuchet MS", serif/sans-serif genéricos).
- NO incluyas <script> ni JavaScript, ni imágenes externas (<img src="http...">). Puedes usar emoji, formas CSS, gradientes y bordes como decoración.
- Debe verse bien tanto en pantalla como impreso: usa buen contraste, tamaños de fuente legibles (mínimo 14px para el cuerpo), y agrega un bloque @media print razonable (oculta fondos muy oscuros o ajusta márgenes si hace falta).
- El layout debe ser legible en anchos desde ~380px hasta ~900px (usa unidades relativas, max-width, flex/grid).

Menú a incluir (JSON):
${JSON.stringify(menuData)}`;

  const anthropic = new Anthropic({ apiKey });

  try {
    const message = await anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 8000,
      system: systemPrompt,
      messages: [
        {
          role: "user",
          content: "Genera el HTML del menú diseñado siguiendo exactamente las reglas indicadas.",
        },
      ],
    });

    const textBlock = message.content.find((block) => block.type === "text");
    const raw = textBlock && textBlock.type === "text" ? textBlock.text : "";

    const cleaned = raw
      .trim()
      .replace(/^```(html)?/i, "")
      .replace(/```$/, "")
      .trim();

    if (!cleaned.toLowerCase().includes("<html")) {
      return NextResponse.json(
        { error: "La IA no devolvió un documento HTML válido. Intenta de nuevo." },
        { status: 502 }
      );
    }

    return NextResponse.json({ html: cleaned });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error desconocido";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
