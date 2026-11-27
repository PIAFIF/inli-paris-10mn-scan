// Code d'accès : stocké sous forme d'empreinte PBKDF2-SHA256 salée, jamais en clair.

const KEY = 'trot.pin.v1';
const ATTEMPTS_KEY = 'trot.pin.attempts';
const ITERATIONS = 150000;

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* idem */ } },
};

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pin, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export const hasPin = () => Boolean(store.get(KEY));

export async function setPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(pin, salt, ITERATIONS);
  store.set(KEY, { salt: b64(salt), hash: b64(hash), iterations: ITERATIONS });
  store.del(ATTEMPTS_KEY);
}

// Délai d'attente imposé après plusieurs erreurs (ms restantes, 0 si libre).
export function lockoutRemaining() {
  const a = store.get(ATTEMPTS_KEY);
  if (!a || !a.until) return 0;
  return Math.max(0, a.until - Date.now());
}

export async function checkPin(pin) {
  const rec = store.get(KEY);
  if (!rec) return true;
  if (lockoutRemaining() > 0) return false;
  const hash = b64(await derive(pin, unb64(rec.salt), rec.iterations));
  if (hash === rec.hash) { store.del(ATTEMPTS_KEY); return true; }

  const a = store.get(ATTEMPTS_KEY) || { count: 0 };
  a.count += 1;
  // 5 erreurs → 30 s, puis le délai double à chaque nouvelle erreur (max 1 h).
  if (a.count >= 5) a.until = Date.now() + Math.min(30000 * 2 ** (a.count - 5), 3600000);
  store.set(ATTEMPTS_KEY, a);
  return false;
}

export const attemptsLeft = () => Math.max(0, 5 - ((store.get(ATTEMPTS_KEY) || {}).count || 0));

export function removePin() { store.del(KEY); store.del(ATTEMPTS_KEY); }

export const settings = {
  get() {
    return {
      relockAfter: 60, // secondes passées hors de l'appli avant de redemander le code
      invertStart: false,
      ...(store.get('trot.settings') || {}),
    };
  },
  set(patch) { store.set('trot.settings', { ...settings.get(), ...patch }); },
};

export const lastDevice = {
  get: () => store.get('trot.device'),
  set: (d) => store.set('trot.device', d),
  clear: () => store.del('trot.device'),
};
