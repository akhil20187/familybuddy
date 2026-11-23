// Something typed on Today to send in a chat, handed over in memory (never through the
// address bar, so a link can't make the app send a message on someone's behalf).
let pending: { chat: number; text: string } | null = null;

export function sayInChat(chat: number, text: string) {
  pending = { chat, text };
}

/** The text waiting for this chat, if any; it is handed over once. */
export function takeSaid(chat: number) {
  if (!pending || pending.chat !== chat) return null;
  const { text } = pending;
  pending = null;
  return text;
}
