// camera.js — one photo from Pip's front camera, attached to a single chat message.
// The browser takes it only when asked (Claude's express "camera" field, or the camera button),
// and it goes to Claude with that one message and nowhere else: it is never stored, logged or
// sent again with later turns. Memory keeps only the text of the conversation.

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_CHARS = 1_500_000; // base64; the browser sends ~640 px JPEGs of about 40–120 KB

// { type, data } from the browser, or null if it isn't a sane, small image.
export function cleanImage(img) {
  if (!img || typeof img !== 'object') return null;
  if (!IMAGE_TYPES.includes(img.type)) return null;
  if (typeof img.data !== 'string' || !img.data || img.data.length > MAX_IMAGE_CHARS) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(img.data)) return null;
  return { type: img.type, data: img.data };
}

// The messages for Claude, with the photo put in front of the text of the last (user) message.
export function withImage(messages, image) {
  if (!image || !messages.length) return messages;
  const last = messages[messages.length - 1];
  return [...messages.slice(0, -1), {
    role: last.role,
    content: [{ type: 'image', source: { type: 'base64', media_type: image.type, data: image.data } }, { type: 'text', text: last.content }],
  }];
}
