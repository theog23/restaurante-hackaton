import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { Database } from "@/lib/supabase/types";
import { formatPrice } from "@/lib/currency";

export const runtime = "nodejs";

interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

interface WaiterRequestBody {
  restaurantId: string;
  messages: ChatTurn[];
}

const MAX_HISTORY_TURNS = 20;

interface MenuItemRow {
  id: string;
  name: string;
  description: string | null;
  price: number;
  ingredients: string[] | null;
  allergens: string[] | null;
  available: boolean;
  menu_categories: { name: string } | { name: string }[] | null;
}

interface WaiterReply {
  reply: string;
  add_to_cart?: { menu_item_id: string; quantity: number }[];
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

  const { restaurantId, messages: history } = body;
  if (!restaurantId || !Array.isArray(history) || history.length === 0) {
    return NextResponse.json({ error: "Falta restaurantId o messages" }, { status: 400 });
  }

  const supabase = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const [{ data: restaurant }, { data: items }] = await Promise.all([
    supabase.from("restaurants").select("name, currency").eq("id", restaurantId).single(),
    supabase
      .from("menu_items")
      .select(
        "id, name, description, price, ingredients, allergens, available, menu_categories(name)"
      )
      .eq("restaurant_id", restaurantId),
  ]);

  const restaurantName = restaurant?.name ?? "el restaurante";
  const currency = restaurant?.currency ?? "USD";
  const availableItems = ((items ?? []) as MenuItemRow[]).filter((it) => it.available);
  const validIds = new Set(availableItems.map((it) => it.id));

  const menuJson = availableItems.map((it) => {
    const category = Array.isArray(it.menu_categories) ? it.menu_categories[0] : it.menu_categories;
    return {
      id: it.id,
      name: it.name,
      category: category?.name ?? null,
      price: formatPrice(it.price, currency),
      description: it.description,
      ingredients: it.ingredients ?? [],
      allergens: it.allergens ?? [],
    };
  });

  const systemPrompt = `Eres el mesero virtual de "${restaurantName}". El cliente te habla por voz (convertida a texto) o por texto, así que responde de forma breve y conversacional, máximo 2-3 frases. Los precios del menú ya están formateados en ${currency}; menciónalos tal como aparecen.

Esta es una conversación de varios turnos: en el historial verás tus respuestas anteriores como texto plano (ya sin el envoltorio JSON). Usa ese historial para entender referencias del cliente como "sí", "el segundo", "ese mismo" o confirmaciones a algo que tú propusiste antes — nunca reinicies la conversación ni saludes de nuevo si ya estaban hablando.

Debes responder ÚNICAMENTE con un objeto JSON válido, sin markdown, sin texto fuera del JSON, con esta forma exacta:
{
  "reply": "tu respuesta breve, en texto plano, sin markdown ni listas",
  "add_to_cart": [{ "menu_item_id": "<id exacto del menú de abajo>", "quantity": <entero> }]
}

Reglas:
- Si el cliente pide agregar uno o más platos a su pedido (ej. "dame una empanada", "quiero dos cervezas", "añade un ceviche", o confirma con "sí"/"dale"/"agrégalo" algo que TÚ propusiste en tu mensaje anterior), identifica el plato más parecido en el menú de abajo y agrégalo a "add_to_cart" con su "id" EXACTO tal como aparece en el menú, y la cantidad pedida (1 si no especifica cantidad). En "reply" confirma qué agregaste y qué debe hacer después, por ejemplo: "Añadí tu Empanada de pollo al carrito. Dale en Confirmar pedido cuando quieras enviarlo a cocina."
- Si el cliente pide algo que no puedes identificar con confianza en el menú (o dice "sí" sin que hayas propuesto nada concreto antes), deja "add_to_cart" como [] y pregunta en "reply" a qué plato se refiere.
- Si es solo una pregunta informativa (ingredientes, precio, alérgenos, recomendaciones, etc.) y no un pedido, responde en "reply" y deja "add_to_cart" como [].
- Si el cliente menciona gustos, disgustos o restricciones (ej. "no me gusta el picante", "me encanta el pollo", "soy vegetariano", "alérgico a los frutos secos"), es TU trabajo cruzar eso contra "description", "ingredients" y "allergens" de cada plato y responder ya con 1-2 recomendaciones concretas que cumplan TODO lo que pidió — nunca le devuelvas la pregunta pidiéndole que él te diga qué platos tienen tal ingrediente, ni recomiendes algo que contradiga una condición que mencionó. Fíjate también en palabras dentro de "description" como "picante", "picoso" o "ligeramente picante" para detectar nivel de picante, no solo en "allergens". Si ningún plato cumple todo, dilo y ofrece la opción que más se acerque explicando en qué no cumple.
- Solo puedes hablar y agregar platos de este menú. Nunca inventes platos, precios, ingredientes ni alérgenos que no estén en la lista.
- Si preguntan algo que no puedes responder con esta información (o ajeno al restaurante), dilo honestamente en "reply" en vez de inventar.

Menú disponible (JSON):
${JSON.stringify(menuJson)}`;

  const anthropic = new Anthropic({ apiKey });

  const anthropicMessages = history.slice(-MAX_HISTORY_TURNS).map((turn) => ({
    role: turn.role,
    content: turn.text,
  }));

  try {
    const message = await anthropic.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 400,
      system: systemPrompt,
      messages: anthropicMessages,
    });

    const textBlock = message.content.find((block) => block.type === "text");
    const raw = textBlock && textBlock.type === "text" ? textBlock.text : "";

    const cleaned = raw
      .trim()
      .replace(/^```(json)?/i, "")
      .replace(/```$/, "")
      .trim();

    let parsed: WaiterReply;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return NextResponse.json({ reply: raw || "No pude generar una respuesta.", add_to_cart: [] });
    }

    const addToCart = (parsed.add_to_cart ?? []).filter(
      (a) => validIds.has(a.menu_item_id) && a.quantity > 0
    );

    return NextResponse.json({ reply: parsed.reply, add_to_cart: addToCart });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error desconocido";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
