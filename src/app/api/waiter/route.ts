import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { Database } from "@/lib/supabase/types";

export const runtime = "nodejs";

interface WaiterRequestBody {
  restaurantId: string;
  question: string;
}

interface MenuItemRow {
  name: string;
  description: string | null;
  price: number;
  ingredients: string[] | null;
  allergens: string[] | null;
  available: boolean;
  menu_categories: { name: string } | { name: string }[] | null;
}

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY no está configurada en el servidor." },
      { status: 500 }
    );
  }

  let body: WaiterRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const { restaurantId, question } = body;
  if (!restaurantId || !question?.trim()) {
    return NextResponse.json({ error: "Falta restaurantId o question" }, { status: 400 });
  }

  const supabase = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const [{ data: restaurant }, { data: items }] = await Promise.all([
    supabase.from("restaurants").select("name").eq("id", restaurantId).single(),
    supabase
      .from("menu_items")
      .select("name, description, price, ingredients, allergens, available, menu_categories(name)")
      .eq("restaurant_id", restaurantId),
  ]);

  const restaurantName = restaurant?.name ?? "el restaurante";

  const menuText = ((items ?? []) as MenuItemRow[])
    .filter((it) => it.available)
    .map((it) => {
      const category = Array.isArray(it.menu_categories) ? it.menu_categories[0] : it.menu_categories;
      const lines = [`- ${it.name} ($${it.price})`];
      if (category?.name) lines.push(`  Categoría: ${category.name}`);
      if (it.description) lines.push(`  Descripción: ${it.description}`);
      if (it.ingredients?.length) lines.push(`  Ingredientes: ${it.ingredients.join(", ")}`);
      if (it.allergens?.length) lines.push(`  Alérgenos: ${it.allergens.join(", ")}`);
      return lines.join("\n");
    })
    .join("\n\n");

  const systemPrompt = `Eres el mesero virtual de "${restaurantName}". El cliente te habla por voz (convertida a texto), así que responde de forma breve y conversacional, máximo 2-3 frases.

Reglas estrictas:
- Solo puedes hablar del menú de este restaurante, listado abajo. Nunca inventes platos, precios, ingredientes ni alérgenos que no estén ahí.
- Si preguntan algo que no puedes responder con esta información (o algo ajeno al menú), dilo honestamente en vez de inventar.
- No uses markdown ni listas — es una respuesta hablada, texto plano.

Menú disponible:
${menuText || "(Este restaurante todavía no cargó platos en su menú)"}`;

  const anthropic = new Anthropic({ apiKey });

  try {
    const message = await anthropic.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 300,
      system: systemPrompt,
      messages: [{ role: "user", content: question }],
    });

    const textBlock = message.content.find((block) => block.type === "text");
    const answer =
      textBlock && textBlock.type === "text" ? textBlock.text : "No pude generar una respuesta.";

    return NextResponse.json({ answer });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error desconocido";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
