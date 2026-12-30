import { apiFetch, ApiError, extractErrorMessage } from "./api";

export interface SseEvent {
  type: string;
  [key: string]: unknown;
}

export async function streamSseJson(
  url: string,
  body: unknown,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await apiFetch(url, {
    method: "POST",
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(extractErrorMessage(data, `HTTP ${res.status}`), res.status, data);
  }
  if (!res.body) {
    throw new Error("浏览器不支持流式进度");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;

  const consume = (chunk: string) => {
    const dataLine = chunk
      .split("\n")
      .map((line) => line.trimEnd())
      .find((line) => line.startsWith("data:"));
    if (!dataLine) return;
    const payload = dataLine.slice(dataLine.indexOf(":") + 1).trim();
    if (!payload) return;
    const event = JSON.parse(payload) as SseEvent;
    onEvent(event);
    if (event.type === "done" || event.type === "error" || event.type === "cancelled") {
      finished = true;
    }
  };

  while (!finished) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) consume(buffer);
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";
    for (const chunk of chunks) {
      consume(chunk);
      if (finished) break;
    }
  }
}
