import { Scooter, DemoScooter, isNative } from './ble.js';
import * as P from './protocol.js';
import * as Pin from './pin.js';

const $ = (id) => document.getElementById(id);
const demo = new URLSearchParams(location.search).has('demo');

/* ---------------- Journal ---------------- */
const logEl = $('log');
function log(msg, cls = '') {
  const t = new Date().toLocaleTimeString('fr-FR');
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = `${t}  ${msg}`;
  logEl.append(line);
  while (logEl.childElementCount > 400) logEl.firstChild.remove();
  logEl.scrollTop = logEl.scrollHeight;
}
let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/* ---------------- Code d'accès ---------------- */
const gate = {
  mode: 'unlock', // unlock | setup | confirm | verify-change | verify-remove
  entry: '',
  first: '',
  el: $('gate'),

  show(mode) {
    this.mode = mode;
    this.entry = '';
    const cancellable = mode === 'verify-change' || mode === 'verify-remove' || (mode === 'setup' && Pin.hasPin());
    const texts = {
      unlock: ['Accès protégé', 'Code', "d'accès", 'Saisissez votre code pour piloter la trottinette.'],
      setup: ['Première ouverture', 'Créez', 'un code', 'Choisissez un code de 4 à 6 chiffres. Il sera demandé à chaque ouverture.'],
      confirm: ['Confirmation', 'Encore', 'une fois', 'Saisissez le même code pour confirmer.'],
      'verify-change': ['Changer le code', 'Code', 'actuel', 'Saisissez votre code actuel.'],
      'verify-remove': ['Supprimer le code', 'Code', 'actuel', "Sans code, n'importe qui pourra ouvrir l'appli sur ce téléphone."],
    }[mode];
    [$('gate-eyebrow').textContent, $('gate-l1').textContent, $('gate-l2').textContent] = texts;
    this.hint(texts[3]);
    $('key-cancel').innerHTML = cancellable ? 'Annuler' : '&nbsp;';
    $('key-cancel').disabled = !cancellable;
    this.el.classList.remove('hidden');
    $('app').inert = true;
    this.render();
    this.checkLockout();
  },
  hide() {
    this.el.classList.add('hidden');
    $('app').inert = false;
  },
  hint(text, error = false) {
    const h = $('gate-hint');
    h.textContent = text;
    h.classList.toggle('error', error);
  },
  expectedLength() {
    return this.mode === 'setup' || this.mode === 'confirm' ? null : Pin.settings.get().pinLength || null;
  },
  render() {
    const target = this.expectedLength() || (this.mode === 'confirm' ? this.first.length : 6);
    $('pin-dots').innerHTML = Array.from({ length: target }, (_, i) => `<i class="${i < this.entry.length ? 'full' : ''}"></i>`).join('');
    $('gate-ok').hidden = !(this.mode === 'setup' && this.entry.length >= 4);
  },
  shake() {
    const d = $('pin-dots');
    d.classList.remove('shake');
    void d.offsetWidth;
    d.classList.add('shake');
    navigator.vibrate?.(120);
  },
  checkLockout() {
    const ms = Pin.lockoutRemaining();
    const keys = [...document.querySelectorAll('#keypad button')];
    if (ms > 0 && this.mode !== 'setup' && this.mode !== 'confirm') {
      keys.forEach((k) => { if (k.id !== 'key-cancel') k.disabled = true; });
      this.hint(`Trop d'erreurs. Réessayez dans ${Math.ceil(ms / 1000)} s.`, true);
      clearTimeout(this.lockTimer);
      this.lockTimer = setTimeout(() => this.checkLockout(), 1000);
    } else {
      keys.forEach((k) => { if (k.id !== 'key-cancel') k.disabled = false; });
      if ($('gate-hint').textContent.startsWith("Trop d'erreurs")) this.hint('Saisissez votre code.');
    }
  },
  async press(k) {
    if (k === 'cancel') { this.hide(); return; }
    if (k === 'del') { this.entry = this.entry.slice(0, -1); this.render(); return; }
    if (k === 'ok') { if (this.entry.length >= 4) await this.submit(); return; }
    if (this.entry.length >= 6) return;
    this.entry += k;
    this.render();
    const want = this.expectedLength() || (this.mode === 'confirm' ? this.first.length : 6);
    if (this.entry.length === want) await this.submit();
  },
  async submit() {
    const pin = this.entry;
    if (this.mode === 'setup') {
      this.first = pin;
      this.show('confirm');
      return;
    }
    if (this.mode === 'confirm') {
      if (pin !== this.first) {
        this.shake();
        this.show('setup');
        this.hint('Les deux codes ne correspondent pas. Recommencez.', true);
        return;
      }
      await Pin.setPin(pin);
      Pin.settings.set({ pinLength: pin.length });
      toast('Code enregistré.');
      this.hide();
      onUnlocked();
      return;
    }
    const ok = await Pin.checkPin(pin);
    if (!ok) {
      this.shake();
      this.entry = '';
      this.render();
      const left = Pin.attemptsLeft();
      this.hint(left > 0 ? `Code incorrect. ${left} essai${left > 1 ? 's' : ''} avant blocage temporaire.` : 'Code incorrect.', true);
      this.checkLockout();
      return;
    }
    if (this.mode === 'unlock') { this.hide(); onUnlocked(); }
    if (this.mode === 'verify-change') this.show('setup');
    if (this.mode === 'verify-remove') {
      Pin.removePin();
      Pin.settings.set({ pinLength: null });
      toast('Code supprimé.');
      this.hide();
    }
  },
};

$('keypad').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b && !b.disabled) gate.press(b.dataset.k);
});
$('gate-ok').addEventListener('click', () => gate.press('ok'));

let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  const away = hiddenAt ? (Date.now() - hiddenAt) / 1000 : 0;
  hiddenAt = null;
  if (Pin.hasPin() && gate.el.classList.contains('hidden') && away >= Pin.settings.get().relockAfter) {
    closeSettings();
    gate.show('unlock');
  }
});
$('lock-app').addEventListener('click', () => {
  if (!Pin.hasPin()) { gate.show('setup'); return; }
  gate.show('unlock');
});

/* ---------------- Trottinette ---------------- */
const scooter = demo ? new DemoScooter(log) : new Scooter(log);
const state = { speed: 0, locked: null, startBit: null, cruise: null, connecting: false };

const isDirect = () => (state.startBit === null ? null : state.startBit !== Pin.settings.get().invertStart);
const stopped = () => state.speed <= 1;

function render() {
  const c = scooter.connected;
  $('nav-dot').classList.toggle('on', c);
  $('nav-status').textContent = state.connecting ? 'Connexion' : c ? 'Connectée' : 'Hors ligne';
  const btn = $('connect');
  btn.classList.toggle('connected', c);
  btn.classList.toggle('busy', state.connecting);
  $('connect-label').textContent = state.connecting ? '…' : c ? 'Déconnecter' : 'Connecter';

  document.querySelectorAll('#start-mode button, #cruise, #find, #lock-toggle, #park').forEach((b) => { b.disabled = !c; });
  if (c && !stopped()) {
    $('lock-toggle').disabled = true;
    document.querySelectorAll('#start-mode button').forEach((b) => { b.disabled = true; });
  }

  const note = $('control-note');
  note.classList.toggle('warn', c && !stopped());
  note.textContent = !c
    ? 'Connectez la trottinette pour activer les commandes.'
    : !stopped()
      ? 'En mouvement : verrouillage et démarrage ne se changent qu’à l’arrêt.'
      : 'Prête. Les changements sont confirmés par la trottinette.';

  const ls = $('lock-state');
  ls.textContent = state.locked === null ? '—' : state.locked ? 'Verrouillée' : 'Libre';
  ls.className = 'display ' + (state.locked ? 'locked' : state.locked === false ? 'free' : '');
  $('lock-toggle-text').textContent = state.locked ? 'Déverrouiller' : 'Verrouiller';

  const d = isDirect();
  $('start-value').textContent = d === null ? '—' : d ? 'Direct' : 'Au pied';
  document.querySelectorAll('#start-mode button').forEach((b) => {
    b.setAttribute('aria-checked', String(d !== null && (b.dataset.mode === 'direct') === d));
  });

  $('cruise').setAttribute('aria-pressed', String(Boolean(state.cruise)));
  $('cruise-state').textContent = state.cruise === null ? '—' : state.cruise ? 'Activé' : 'Coupé';
}

scooter.addEventListener('frame', (e) => {
  const r = P.parse(e.detail);
  if (r.type === 'live') {
    state.speed = r.speed;
    $('speed').textContent = r.speed.toFixed(1);
    $('voltage').textContent = `${r.voltage.toFixed(1)} V`;
    if (r.battery !== null) {
      $('battery').textContent = `${r.battery} %`;
      $('battery-bar').style.width = `${Math.min(100, r.battery)}%`;
    }
    if (r.temperature !== null) $('temperature').textContent = `${r.temperature} °C`;
  } else if (r.type === 'info') {
    state.locked = r.locked;
    state.startBit = r.startBit;
    state.cruise = r.cruise;
    $('gear').textContent = r.gear || '—';
    $('trip').textContent = r.trip.toFixed(1);
    $('total').textContent = `${r.total} km`;
  }
  $('convention').textContent = P.getConvention() === 'hex' ? 'FAAF · hex' : 'FAAF · déc';
  render();
});
scooter.addEventListener('connected', () => {
  state.connecting = false;
  $('device-name').textContent = scooter.device?.name || scooter.device?.deviceId || 'Trottinette';
  toast('Trottinette connectée.');
  render();
});
scooter.addEventListener('disconnected', () => {
  state.locked = state.startBit = state.cruise = null;
  state.speed = 0;
  $('speed').textContent = '0.0';
  render();
});

async function connect({ pickNew = false, all = false } = {}) {
  if (state.connecting) return;
  state.connecting = true;
  render();
  try {
    let device = !pickNew && isNative() ? Pin.lastDevice.get() : null;
    if (!device || demo) device = await scooter.pick({ all });
    await scooter.connect(device);
    Pin.lastDevice.set({ deviceId: device.deviceId, name: device.name });
  } catch (err) {
    const msg = err?.message || String(err);
    log(`Erreur : ${msg}`, 'err');
    if (!/cancel|annul/i.test(msg)) toast(`Connexion impossible : ${msg}`);
    // Appareil mémorisé injoignable : on repasse par la liste.
    if (!pickNew && Pin.lastDevice.get() && !/cancel|annul/i.test(msg)) {
      state.connecting = false;
      render();
      return connect({ pickNew: true, all });
    }
  }
  state.connecting = false;
  render();
}

async function command(name, value, label) {
  try {
    await scooter.send(P.codes()[name], [value]);
    if (label) toast(label);
    setTimeout(() => scooter.send(P.STATUS_REQUEST).catch(() => {}), 250);
  } catch (err) {
    log(`Erreur : ${err.message}`, 'err');
    toast(err.message);
  }
}

$('connect').addEventListener('click', () => (scooter.connected ? scooter.disconnect() : connect()));

$('lock-toggle').addEventListener('click', () => {
  if (!stopped()) return toast('Arrêtez-vous d’abord.');
  const lock = !state.locked;
  command('lock', lock ? P.LOCK : P.UNLOCK, lock ? 'Verrouillage envoyé.' : 'Déverrouillage envoyé.');
});

$('start-mode').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (!stopped()) return toast('Arrêtez-vous d’abord.');
  const direct = b.dataset.mode === 'direct';
  const invert = Pin.settings.get().invertStart;
  const value = direct !== invert ? P.START_DIRECT : P.START_KICK;
  command('start', value, direct ? 'Démarrage direct demandé.' : 'Démarrage au pied demandé.');
});

$('cruise').addEventListener('click', () => command('cruise', state.cruise ? P.OFF : P.ON));

let findTimer;
$('find').addEventListener('click', () => {
  command('find', P.ON, 'La trottinette sonne…');
  clearTimeout(findTimer);
  findTimer = setTimeout(() => scooter.connected && command('find', P.OFF), 5000);
});

$('park').addEventListener('click', async () => {
  if (!stopped()) return toast('Arrêtez-vous d’abord.');
  await command('lock', P.LOCK);
  setTimeout(async () => {
    await scooter.disconnect();
    toast('Trottinette verrouillée et déconnectée.');
  }, 700);
});

$('copy-log').addEventListener('click', async () => {
  const text = [...logEl.children].map((l) => l.textContent).join('\n');
  try { await navigator.clipboard.writeText(text); toast('Journal copié.'); }
  catch {
    const r = document.createRange(); r.selectNodeContents(logEl);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    toast('Journal sélectionné : copiez-le.');
  }
});

/* ---------------- Réglages ---------------- */
function openSettings() {
  const s = Pin.settings.get();
  $('relock').value = String(s.relockAfter);
  $('invert-start').checked = s.invertStart;
  $('remove-pin').parentElement.hidden = !Pin.hasPin();
  $('change-pin').textContent = Pin.hasPin() ? "Changer le code d'accès" : "Créer un code d'accès";
  $('settings').hidden = false;
}
function closeSettings() { $('settings').hidden = true; }
$('open-settings').addEventListener('click', openSettings);
$('settings').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSettings(); });
$('relock').addEventListener('change', (e) => Pin.settings.set({ relockAfter: Number(e.target.value) }));
$('invert-start').addEventListener('change', (e) => { Pin.settings.set({ invertStart: e.target.checked }); render(); });
$('change-pin').addEventListener('click', () => { closeSettings(); gate.show(Pin.hasPin() ? 'verify-change' : 'setup'); });
$('remove-pin').addEventListener('click', () => { closeSettings(); gate.show('verify-remove'); });
$('forget-device').addEventListener('click', () => { Pin.lastDevice.clear(); toast('Trottinette oubliée.'); });
$('pick-any').addEventListener('click', async () => {
  closeSettings();
  if (scooter.connected) await scooter.disconnect();
  connect({ pickNew: true, all: true });
});

/* ---------------- Apparitions ---------------- */
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}, { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

/* ---------------- Démarrage ---------------- */
let started = false;
function onUnlocked() {
  render();
  if (started) return;
  started = true;
  log(demo ? 'Mode démo.' : isNative() ? 'Appli Android prête.' : 'Web Bluetooth prêt.');
  if (isNative() && Pin.lastDevice.get()) connect();
}

render();
gate.show(Pin.hasPin() ? 'unlock' : 'setup');
