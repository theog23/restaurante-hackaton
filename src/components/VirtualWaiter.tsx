"use client";

import { useEffect, useRef, useState } from "react";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

interface CartAddition {
  menu_item_id: string;
  quantity: number;
}

interface Props {
  restaurantId: string;
  onAddToCart: (additions: CartAddition[]) => void;
}

interface SpeechRecognitionResultEvent extends Event {
  results: { [index: number]: { [index: number]: { transcript: string } } };
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionWindow {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
}

export default function VirtualWaiter({ restaurantId, onAddToCart }: Props) {
  const [supported] = useState(() => {
    if (typeof window === "undefined") return false;
    const w = window as unknown as SpeechRecognitionWindow;
    return Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
  });
  const [listening, setListening] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<ChatMessage[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    const w = window as unknown as SpeechRecognitionWindow;
    const SpeechRecognitionCtor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      return;
    }

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = "es-419";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      askWaiter(transcript);
    };
    recognition.onerror = () => {
      setListening(false);
      setError("No pude escucharte, intenta de nuevo.");
    };
    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, loading]);

  function startListening() {
    if (!recognitionRef.current) return;
    setError(null);
    setListening(true);
    recognitionRef.current.start();
  }

  async function askWaiter(question: string) {
    const trimmed = question.trim();
    if (!trimmed) return;
    const historyWithQuestion = [...messagesRef.current, { role: "user" as const, text: trimmed }];
    setMessages(historyWithQuestion);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/waiter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, messages: historyWithQuestion }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Error al consultar al mesero");
      setMessages((prev) => [...prev, { role: "assistant", text: json.reply }]);
      if (json.add_to_cart?.length > 0) {
        onAddToCart(json.add_to_cart);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
    } finally {
      setLoading(false);
    }
  }

  function handleTextSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = textInput.trim();
    if (!q) return;
    setTextInput("");
    askWaiter(q);
  }

  return (
    <div className="mb-6 rounded-lg border border-zinc-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-zinc-900">🤖 Mesero virtual</p>
        {supported && (
          <button
            onClick={startListening}
            disabled={listening || loading}
            className={`flex h-9 w-9 items-center justify-center rounded-full text-white disabled:opacity-50 ${
              listening ? "animate-pulse bg-red-500" : "bg-zinc-900"
            }`}
            aria-label="Preguntar por voz"
          >
            🎙️
          </button>
        )}
      </div>

      {messages.length > 0 && (
        <div className="mt-3 flex max-h-[420px] flex-col gap-2 overflow-y-auto scroll-smooth">
          {messages.map((m, i) => (
            <div
              key={i}
              className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                m.role === "user"
                  ? "self-end bg-zinc-900 text-white"
                  : "self-start bg-zinc-100 text-zinc-800"
              }`}
            >
              {m.text}
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>
      )}

      {listening && <p className="mt-2 text-xs text-zinc-500">Escuchando...</p>}
      {loading && <p className="mt-2 text-xs text-zinc-500">Pensando...</p>}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      <form onSubmit={handleTextSubmit} className="mt-3 flex gap-2">
        <input
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder={supported ? "O escribe tu pregunta..." : "Escribe tu pregunta sobre el menú..."}
          className="flex-1 rounded border border-zinc-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-50"
        >
          Enviar
        </button>
      </form>
    </div>
  );
}
