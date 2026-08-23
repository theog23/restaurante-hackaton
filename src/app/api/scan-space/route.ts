import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const SYSTEM_PROMPT = `Eres un asistente que estima el plano de un restaurante a partir de fotos tomadas por el dueño con su celular.
Analiza todas las fotos en conjunto (son del mismo local, distintos ángulos) y devuelve SOLO un objeto JSON, sin texto adicional, sin markdown, con esta forma exacta:

{
  "perimeter": [[x, y], ...],
  "tables": [
    { "label": "Mesa 1", "x": number, "y": number, "width": number, "height": number, "shape": "rect" | "circle", "seats": number }
  ],
  "wall_color": "#rrggbb",
  "floor_color": "#rrggbb",
  "table_color": "#rrggbb",
  "notes": "string breve explicando supuestos o incertidumbre"
}

Reglas:
- Usa un sistema de coordenadas top-down (vista de planta) en un rango de 0 a 100 para x e y.
- "perimeter" es una lista ordenada de puntos (mínimo 4) que forman el contorno aproximado del salón principal visible en las fotos.
- Cada elemento de "tables" es una mesa o zona de mesas que puedas identificar. width/height están en las mismas unidades 0-100.
- "wall_color", "floor_color" y "table_color": mira con atención el tono, la saturación y el brillo REALES de las paredes, el piso y las mesas en las fotos, y devuelve el código hexadecimal que más se le parezca. Esto es una estimación de color visual (no medición de laboratorio), pero debe reflejar el color que efectivamente se ve — evita por defecto grises o tonos genéricos "seguros"; si las fotos muestran madera clara, pon un hex de madera clara; si muestran una pared verde oscuro, pon un hex verde oscuro, etc. Solo usa un gris neutro si el elemento realmente es gris/blanco en las fotos. Si varían entre fotos, usa el tono que predomine en la mayoría de ellas.
- Esto es una ESTIMACIÓN visual, no una medición exacta. Si no puedes distinguir mesas individuales, agrupa razonablemente.
- Si las fotos no muestran suficiente información, igual devuelve tu mejor estimación con menos detalle, nunca inventes datos que contradigan lo visible.
- No incluyas explicaciones fuera del JSON.`;

interface ScanRequestBody {
  images: { base64: string; mediaType: string }[];
  restaurantName?: string;
}

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY no está configurada en el servidor." },
      { status: 500 }
    );
  }

  let body: ScanRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const images = body.images ?? [];
  if (images.length < 1 || images.length > 8) {
    return NextResponse.json(
      { error: "Envía entre 1 y 8 fotos." },
      { status: 400 }
    );
  }

  const anthropic = new Anthropic({ apiKey });

  const imageBlocks = images.map((img) => ({
    type: "image" as const,
    source: {
      type: "base64" as const,
      media_type: img.mediaType as "image/jpeg" | "image/png" | "image/webp",
      data: img.base64,
    },
  }));

  try {
    const message = await anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            ...imageBlocks,
            {
              type: "text",
              text: `Estas son ${images.length} fotos del local "${body.restaurantName ?? "el restaurante"}". Devuelve el JSON del plano estimado.`,
            },
          ],
        },
      ],
    });

    const textBlock = message.content.find((block) => block.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return NextResponse.json(
        { error: "Claude no devolvió texto." },
        { status: 502 }
      );
    }

    const cleaned = textBlock.text
      .trim()
      .replace(/^```(json)?/i, "")
      .replace(/```$/, "")
      .trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return NextResponse.json(
        { error: "No se pudo interpretar la respuesta de la IA.", raw: cleaned },
        { status: 502 }
      );
    }

    return NextResponse.json({ result: parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error desconocido";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
