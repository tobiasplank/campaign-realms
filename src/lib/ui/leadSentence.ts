/**
 * Messages of the vault and the sign-in start with what is the case and go on
 * with what helps ("Zu wenig Speicher frei. Schließe andere Tabs ..."): the
 * first sentence is the title of the note, the rest its text (Alert.tsx).
 */
export function leadSentence(message: string): { title: string; text: string } {
  const end = /(?<=\p{L}{2})[.!?](?=\s+\p{Lu})/u.exec(message)?.index;
  return end === undefined ? { title: '', text: message } : { title: message.slice(0, message[end] === '.' ? end : end + 1), text: message.slice(end + 1).trimStart() };
}
