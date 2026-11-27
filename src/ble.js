import { BleClient } from '@capacitor-community/bluetooth-le';
import { Capacitor } from '@capacitor/core';
import { frame, toHex, FrameReader, STATUS_REQUEST } from './protocol.js';

const uuid = (short) => `0000${short}-0000-1000-8000-00805f9b34fb`;
const CANDIDATES = [
  { service: uuid('fee0'), characteristic: uuid('fee2') },
  { service: uuid('fee0'), characteristic: uuid('fee1') },
  { service: uuid('fff0'), characteristic: uuid('fff1') },
];

export const isNative = () => Capacitor.isNativePlatform();

export class Scooter extends EventTarget {
  constructor(log) {
    super();
    this.log = log;
    this.device = null;
    this.target = null;
    this.reader = new FrameReader();
    this.poll = null;
    this.initialized = false;
  }

  get connected() { return Boolean(this.target); }

  async init() {
    if (this.initialized) return;
    await BleClient.initialize({ androidNeverForLocation: false });
    if (isNative() && !(await BleClient.isEnabled())) {
      this.log('Bluetooth désactivé, demande d’activation…');
      await BleClient.requestEnable();
    }
    this.initialized = true;
  }

  async pick({ all = false } = {}) {
    await this.init();
    const opts = {
      optionalServices: [uuid('fee0'), uuid('fff0')],
    };
    if (!all) opts.namePrefix = 'vA-';
    const d = await BleClient.requestDevice(opts);
    this.log(`Appareil choisi : ${d.name || '(sans nom)'} ${d.deviceId}`);
    return d;
  }

  async connect(device) {
    await this.init();
    this.device = device;
    this.log(`Connexion à ${device.name || device.deviceId}…`);
    await BleClient.connect(device.deviceId, () => this.onDisconnect(), { timeout: 15000 });

    const services = await BleClient.getServices(device.deviceId);
    for (const s of services) {
      this.log(`Service ${s.uuid.slice(4, 8).toUpperCase()} : ${s.characteristics.map((c) => c.uuid.slice(4, 8).toUpperCase()).join(', ')}`);
    }
    const has = (c) => services.some((s) => s.uuid === c.service && s.characteristics.some((k) => k.uuid === c.characteristic));
    this.target = CANDIDATES.find(has);
    if (!this.target) {
      await BleClient.disconnect(device.deviceId).catch(() => {});
      throw new Error('Caractéristique FEE2 / FFF1 introuvable sur cet appareil.');
    }
    this.log(`Canal : ${this.target.service.slice(4, 8).toUpperCase()}/${this.target.characteristic.slice(4, 8).toUpperCase()}`);

    await BleClient.startNotifications(device.deviceId, this.target.service, this.target.characteristic, (dv) => {
      const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      this.log(`← ${toHex(bytes)}`, 'rx');
      const frames = this.reader.push(bytes);
      // Trame sans en-tête : on la transmet telle quelle.
      if (!frames.length && bytes[0] !== 0xfa) frames.push(Array.from(bytes));
      for (const f of frames) this.dispatchEvent(new CustomEvent('frame', { detail: f }));
    });

    this.dispatchEvent(new Event('connected'));
    await this.send(STATUS_REQUEST);
    clearInterval(this.poll);
    this.poll = setInterval(() => this.send(STATUS_REQUEST).catch(() => {}), 1500);
  }

  async send(code, data = []) {
    if (!this.target) throw new Error('Trottinette non connectée');
    const bytes = frame(code, data);
    if (code !== STATUS_REQUEST) this.log(`→ ${toHex(bytes)}`, 'tx');
    const dv = new DataView(bytes.buffer);
    try {
      await BleClient.writeWithoutResponse(this.device.deviceId, this.target.service, this.target.characteristic, dv);
    } catch {
      await BleClient.write(this.device.deviceId, this.target.service, this.target.characteristic, dv);
    }
  }

  onDisconnect() {
    clearInterval(this.poll);
    this.target = null;
    this.log('Déconnectée.');
    this.dispatchEvent(new Event('disconnected'));
  }

  async disconnect() {
    clearInterval(this.poll);
    if (this.device) await BleClient.disconnect(this.device.deviceId).catch(() => {});
    this.onDisconnect();
  }
}

// Mode démo (?demo) : simule une trottinette pour tester l'interface sans Bluetooth.
export class DemoScooter extends Scooter {
  async pick() { return { deviceId: 'A9:E9:F2:64:7F:9C', name: 'vA-A9E9F2647F9C' }; }
  async connect(device) {
    this.device = device;
    this.state = { locked: true, start: 1, cruise: false, speed: 0 };
    this.target = {};
    this.log(`Connexion à ${device.name} (démo)`);
    this.dispatchEvent(new Event('connected'));
    this.poll = setInterval(() => this.emit(), 1000);
    this.emit();
  }
  emit() {
    const s = this.state;
    const v = 4120 + Math.round(Math.random() * 10);
    const sp = s.locked ? 0 : Math.round(Math.max(0, s.speed + (Math.random() - 0.5) * 6));
    s.speed = sp;
    const live = [0, 0x16, 6, v >> 8, v & 255, sp >> 8, sp & 255, 78, 31];
    const b0 = 2 | (s.start === 1 ? 32 : 0) | (s.cruise ? 64 : 0);
    const info = [0, 0x17, 6, b0, s.locked ? 2 : 0, 0, 37, 0x01, 0x8b];
    for (const f of [live, info]) this.dispatchEvent(new CustomEvent('frame', { detail: f }));
  }
  async send(code, data = []) {
    this.log(`→ ${toHex(frame(code, data))}`, 'tx');
    const s = this.state;
    if (code === 0x51) s.locked = data[0] === 2;
    if (code === 0x53) s.start = data[0];
    if (code === 0x54) s.cruise = data[0] === 1;
    if (code === 0x51 && data[0] === 1) s.speed = 0;
    setTimeout(() => this.emit(), 150);
  }
  async disconnect() { clearInterval(this.poll); this.onDisconnect(); }
}
