export type CallbackAction =
  | { type: 'reroll' }
  | { type: 'save'; ref: string }
  | { type: 'unsave'; ref: string }
  | { type: 'list'; page: number }
  | { type: 'view'; ref: string; page: number }
  | { type: 'delete'; ref: string; page: number }
  | { type: 'back' };

const REF_PATTERN = /^\d{1,2}\.\d{1,2}$/;

export function encodeCallback(action: CallbackAction): string {
  switch (action.type) {
    case 'reroll':
      return 'r';
    case 'save':
      return `s:${action.ref}`;
    case 'unsave':
      return `u:${action.ref}`;
    case 'list':
      return `l:${action.page}`;
    case 'view':
      return `v:${action.ref}:${action.page}`;
    case 'delete':
      return `d:${action.ref}:${action.page}`;
    case 'back':
      return 'b';
  }
}

export function parseCallbackData(data: string): CallbackAction | null {
  if (!data || data.length > 64) {
    return null;
  }
  if (data === 'r') {
    return { type: 'reroll' };
  }
  if (data === 'b') {
    return { type: 'back' };
  }

  const parts = data.split(':');
  const op = parts[0];

  if ((op === 's' || op === 'u') && parts.length === 2) {
    const ref = parts[1];
    if (!REF_PATTERN.test(ref)) return null;
    return op === 's' ? { type: 'save', ref } : { type: 'unsave', ref };
  }

  if (op === 'l' && parts.length === 2) {
    const page = Number.parseInt(parts[1], 10);
    if (!Number.isInteger(page) || page < 0 || String(page) !== parts[1]) return null;
    return { type: 'list', page };
  }

  if ((op === 'v' || op === 'd') && parts.length === 3) {
    const ref = parts[1];
    const page = Number.parseInt(parts[2], 10);
    if (!REF_PATTERN.test(ref)) return null;
    if (!Number.isInteger(page) || page < 0 || String(page) !== parts[2]) return null;
    return op === 'v' ? { type: 'view', ref, page } : { type: 'delete', ref, page };
  }

  return null;
}
