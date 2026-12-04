import type { WidgetMode } from "./config.js";

export const WORKSPACE_APP_URI = "ui://devspace/workspace-app.html";

/** Largest combined diff a show_changes card carries; the model-facing summary is unaffected. */
export const REVIEW_CARD_MAX_CHARS = 256 * 1024;

/** Largest text payload any other card carries (only attached in `full` widget mode). */
export const TOOL_CARD_MAX_CHARS = 64 * 1024;

export type ToolWidgetKind =
  | "workspace"
  | "read"
  | "write"
  | "edit"
  | "search"
  | "directory"
  | "shell"
  | "show_changes";

interface ToolDefinitionMeta extends Record<string, unknown> {
  ui: {
    resourceUri: string;
    visibility: ["model"];
  };
}

interface ToolWidgetDescriptorMeta {
  _meta: ToolDefinitionMeta | Record<string, never>;
}

type CardContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export interface CardPayload {
  content?: CardContent[];
  patch?: string;
  diff?: string;
}

export interface ToolCard extends Record<string, unknown> {
  payload?: CardPayload;
}

export interface CappedCardPayload {
  content?: Array<{ type: "text"; text: string }>;
  patch?: string;
  diff?: string;
  truncated?: true;
  omittedLines?: number;
}

export interface ToolCardMeta {
  _meta?: {
    tool: string;
    card: Record<string, unknown>;
  };
}

export function shouldAttachWidget(mode: WidgetMode, kind: ToolWidgetKind): boolean {
  switch (mode) {
    case "off":
      return false;
    case "changes":
      return kind === "workspace" || kind === "show_changes";
    case "full":
      return true;
  }
}

/** Tool-definition `_meta` that points a host at the card resource, when this tool shows a card. */
export function toolWidgetDescriptorMeta(
  mode: WidgetMode,
  kind: ToolWidgetKind,
): ToolWidgetDescriptorMeta {
  if (!shouldAttachWidget(mode, kind)) return { _meta: {} };

  return {
    _meta: {
      ui: {
        resourceUri: WORKSPACE_APP_URI,
        visibility: ["model"],
      },
    },
  };
}

/**
 * Tool-result `_meta` carrying the card's data, or nothing when this tool shows no card.
 *
 * Card data is a host-side copy of the result for the widget. Hosts keep every
 * result for the whole conversation, so the copy is omitted when no card will
 * render it and capped when one will. The model-facing `content` is untouched.
 */
export function cardMeta(
  mode: WidgetMode,
  kind: ToolWidgetKind,
  tool: string,
  card: ToolCard,
): ToolCardMeta {
  if (!shouldAttachWidget(mode, kind)) return {};

  const maxChars = kind === "show_changes" ? REVIEW_CARD_MAX_CHARS : TOOL_CARD_MAX_CHARS;
  const { payload, ...rest } = card;

  return {
    _meta: {
      tool,
      card: payload ? { ...rest, payload: capCardPayload(payload, maxChars) } : rest,
    },
  };
}

export interface CappedText {
  text: string;
  truncated: boolean;
  omittedLines: number;
}

/** Keep whole leading lines of `text` within `maxChars`. */
export function capCardText(text: string, maxChars: number): CappedText {
  if (text.length <= maxChars) return { text, truncated: false, omittedLines: 0 };

  // Kept text is `cut + 1` characters, so the newline must sit before index `maxChars`.
  const cut = text.lastIndexOf("\n", maxChars - 1);
  const kept = cut > 0 ? text.slice(0, cut + 1) : text.slice(0, maxChars);
  const omitted = text.slice(kept.length);
  const omittedLines = omitted.split("\n").length - (omitted.endsWith("\n") ? 1 : 0);

  return { text: kept, truncated: true, omittedLines };
}

function capCardPayload(payload: CardPayload, maxChars: number): CappedCardPayload {
  let remaining = maxChars;
  let omittedLines = 0;
  let truncated = false;

  const take = (text: string): string => {
    const capped = capCardText(text, Math.max(remaining, 0));
    remaining -= capped.text.length;
    if (capped.truncated) {
      truncated = true;
      omittedLines += capped.omittedLines;
    }

    return capped.text;
  };

  const capped: CappedCardPayload = {};

  if (payload.patch !== undefined) capped.patch = take(payload.patch);
  else if (payload.diff !== undefined) capped.diff = take(payload.diff);

  if (payload.content) {
    capped.content = payload.content.map((item) => (
      item.type === "text"
        ? { type: "text", text: take(item.text) }
        // Image bytes already travel in the model-facing content; the card only labels them.
        : { type: "text", text: `[${item.mimeType} image]` }
    ));
  }

  if (truncated) {
    capped.truncated = true;
    capped.omittedLines = omittedLines;
  }

  return capped;
}
