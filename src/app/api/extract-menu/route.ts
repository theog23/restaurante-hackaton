import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const SYSTEM_PROMPT = `Eres un asistente que extrae el menú de un restaurante a partir de fotos o un PDF de su carta física.
Devuelve SOLO un objeto JSON, sin texto adicional, sin markdown, con esta forma exacta:

{
  "categories": [
    {
      "name": "string - nombre de la categoría tal como aparece (ej. Entradas, Platos fuertes, Bebidas, Postres)",
      "items": [
        { "name": "string", "description": "string o null si no hay descripción visible", "price": number }
      ]
    }
  ],
  "notes": "string breve sobre precios dudosos, texto ilegible o supuestos hechos; vacío si no aplica"
}

Reglas:
- Extrae los platos EXACTAMENTE como aparecen en la carta. No inventes platos, descripciones ni precios que no estén visibles.
- El precio debe ser solo el número, sin símbolo de moneda (ej. 12.5, no "$12.50" ni "S/12.50"). Si no puedes leer un precio con certeza, usa 0 y explica cuál en "notes".
- Si un plato no tiene categoría explícita en la carta, agrúpalo bajo una categoría razonable como "Otros".
- Si el material no muestra un menú legible, devuelve "categories": [] y explica por qué en "notes".
- No incluyas explicaciones fuera del JSON.`;

interface ImageInput {
  base64: string;
  mediaType: string;
}

interface ExtractRequestBody {
  images?: ImageInput[];
  pdf?: { base64: string };
}

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY no está configurada en el servidor." },
      { status: 500 }
    );
  }

  let body: ExtractRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const images = body.images ?? [];
  const pdf = body.pdf ?? null;

  if (images.length === 0 && !pdf) {
    return NextResponse.json(
      { error: "Sube al menos una foto o un PDF de tu carta." },
      { status: 400 }
    );
  }
  if (images.length > 8) {
    return NextResponse.json({ error: "Máximo 8 fotos por extracción." }, { status: 400 });
  }

  const content: Anthropic.Messages.ContentBlockParam[] = [];

  for (const img of images) {
    content.push({
      type: "image",
      source: {
        type: "base64",
        media_type: img.mediaType as "image/jpeg" | "image/png" | "image/webp",
        data: img.base64,
      },
    });
  }

  if (pdf) {
    content.push({
      type: "document",
      source: {
        type: "base64",
        media_type: "application/pdf",
        data: pdf.base64,
      },
    });
  }

  content.push({
    type: "text",
    text: "Extrae el menú de este material y devuelve el JSON con la estructura indicada.",
  });

  const anthropic = new Anthropic({ apiKey });

  try {
    const message = await anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content }],
    });

    const textBlock = message.content.find((block) => block.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return NextResponse.json({ error: "Claude no devolvió texto." }, { status: 502 });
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
