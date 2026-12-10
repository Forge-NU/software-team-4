import { API_URL } from "@/api/client";

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ChatSuggestion = {
  name: string;
  building_id: number | null;
  detail: string;
};

export type ChatResult = {
  reply: string;
  suggestions: ChatSuggestion[];
};

const CHAT_TIMEOUT_MS = 60_000;

export async function postChat(message: string, history: ChatTurn[]): Promise<ChatResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_URL}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Chat failed with HTTP ${response.status}`);
    return (await response.json()) as ChatResult;
  } finally {
    clearTimeout(timeout);
  }
}
