// Protocole de la trottinette (extrait de l'appli Vicont 1.0.69).
// Trame : FA AF A5 5A | code | longueur | données... | somme
// somme = (0x5A + code + longueur + données) & 0xFF

export const HEADER = [0xfa, 0xaf, 0xa5, 0x5a];

// Codes des commandes et des trames d'état.
// « hex » : 51 → 0x51, 16 → 0x16 (convention par défaut).
// « dec » : 51 → 0x33, 16 → 0x10. La convention se détecte toute seule
// dès que la trottinette renvoie sa première trame d'état.
const CODES = {
  hex: { lock: 0x51, find: 0x52, start: 0x53, cruise: 0x54, live: 0x16, info: 0x17 },
  dec: { lock: 51, find: 52, start: 53, cruise: 54, live: 16, info: 17 },
};
let convention = 'hex';
export const getConvention = () => convention;
export const codes = () => CODES[convention];

export const STATUS_REQUEST = 0x01;

export function frame(code, data = []) {
  const body = [code, data.length, ...data];
  const sum = (0x5a + body.reduce((a, b) => a + b, 0)) & 0xff;
  return Uint8Array.from([...HEADER, ...body, sum]);
}

export const toHex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ').toUpperCase();

// Découpe un flux de notifications en trames complètes.
export class FrameReader {
  constructor() { this.buf = []; }
  push(bytes) {
    this.buf.push(...bytes);
    const out = [];
    for (;;) {
      const start = this.findHeader();
      if (start < 0) { this.buf = this.buf.slice(-3); break; }
      if (start > 0) this.buf = this.buf.slice(start);
      if (this.buf.length < 7) break;
      const len = this.buf[5];
      const total = 4 + 2 + len + 1;
      if (this.buf.length < total) break;
      out.push(this.buf.slice(0, total));
      this.buf = this.buf.slice(total);
    }
    return out;
  }
  findHeader() {
    for (let i = 0; i + 3 < this.buf.length; i++) {
      if (HEADER.every((h, k) => this.buf[i + k] === h)) return i;
    }
    return -1;
  }
}

// Certaines trottinettes renvoient la trame sans l'en-tête :
// [0] = ?, [1] = code, [2] = longueur, [3...] = données.
export function splitRaw(bytes) {
  const b = Array.from(bytes);
  if (HEADER.every((h, k) => b[k] === h)) {
    return { code: b[4], len: b[5], data: b.slice(6, 6 + b[5]) };
  }
  return { code: b[1], len: b[2], data: b.slice(3, 3 + b[2]) };
}

const u16 = (d, i) => ((d[i] ?? 0) << 8) | (d[i + 1] ?? 0);

export function parse(bytes) {
  const { code, data: d } = splitRaw(bytes);

  // Détection de la convention à partir des trames d'état.
  if (code === CODES.dec.live || code === CODES.dec.info) convention = 'dec';
  else if (code === CODES.hex.live || code === CODES.hex.info) convention = 'hex';

  const c = codes();
  if (code === c.live) {
    return {
      type: 'live',
      voltage: u16(d, 0) / 100,
      speed: u16(d, 2) / 10,
      battery: d[4] ?? null,
      temperature: d[5] ?? null,
    };
  }
  if (code === c.info) {
    const b0 = d[0] ?? 0;
    const b1 = d[1] ?? 0;
    return {
      type: 'info',
      gear: b0 & 0x0f,
      startBit: Boolean(b0 & (1 << 5)),
      cruise: Boolean(b0 & (1 << 6)),
      locked: Boolean(b1 & (1 << 1)),
      trip: u16(d, 2) / 10,
      total: u16(d, 4),
    };
  }
  return { type: 'unknown', code };
}

// Valeurs envoyées.
export const ON = 1;
export const OFF = 2;
export const UNLOCK = 1;
export const LOCK = 2;
// Corrigé après essai sur la trottinette : 1 = démarrage direct, 2 = au pied.
export const START_DIRECT = 1;
export const START_KICK = 2;
