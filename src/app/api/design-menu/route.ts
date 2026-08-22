import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { Database } from "@/lib/supabase/types";
import { isMenuTheme } from "@/lib/menuTheme";

export const runtime = "nodejs";

interface DesignRequestBody {
  restaurantId: string;
}

const SYSTEM_PROMPT = `Eres un diseñador de identidad visual especializado en restaurantes. A partir del nombre de un restaurante y una descripción de su ambiente/estilo, propones una paleta y tipografía para su menú digital.

Responde ÚNICAMENTE con un objeto JSON válido, sin markdown, sin texto fuera del JSON, con esta forma exacta:
{
  "primary": "#rrggbb",
  "secondary": "#rrggbb",
  "background": "#rrggbb",
  "cardBackground": "#rrggbb",
  "text": "#rrggbb",
  "accent": "#rrggbb",
  "fontFamily": "string",
  "tagline": "string"
}

Reglas:
- Todos los colores en formato hexadecimal "#rrggbb".
- "text" debe tener buen contraste sobre "background" y "cardBackground" (piensa en legibilidad real, no solo estética).
- "primary" se usa para botones y acentos principales; debe contrastar bien con blanco.
- "fontFamily" debe ser una lista de fuentes CSS separadas por coma, usando SOLO fuentes de sistema/web-safe (ej. Georgia, "Times New Roman", Helvetica, Arial, "Trebuchet MS", Verdana, ui-serif, ui-sans-serif) — nunca fuentes que requieran internet.
- "tagline" es una frase corta (máximo 6 palabras) que capture la identidad del restaurante, en español.
- El estilo debe reflejar coherentemente el contexto dado, no un estilo genérico.`;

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

  const { data: restaurant } = await supabase
    .from("restaurants")
    .select("name, about")
    .eq("id", restaurantId)
    .single();

  if (!restaurant) {
    return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
  }

  const userPrompt = `Restaurante: "${restaurant.name}"
Contexto / estilo / ambiente descrito por el dueño: "${restaurant.about?.trim() || "No se proporcionó contexto adicional; usa un estilo cálido y elegante genérico de restaurante."}"

Devuelve el JSON del tema visual.`;

  const anthropic = new Anthropic({ apiKey });

  try {
    const message = await anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 500,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt }],
    });

    const textBlock = message.content.find((block) => block.type === "text");
    const raw = textBlock && textBlock.type === "text" ? textBlock.text : "";

    const cleaned = raw
      .trim()
      .replace(/^```(json)?/i, "")
      .replace(/```$/, "")
      .trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return NextResponse.json(
        { error: "No se pudo interpretar el diseño generado por la IA." },
        { status: 502 }
      );
    }

    if (!isMenuTheme(parsed)) {
      return NextResponse.json(
        { error: "El diseño generado no tiene el formato esperado." },
        { status: 502 }
      );
    }

    return NextResponse.json({ theme: parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error desconocido";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
