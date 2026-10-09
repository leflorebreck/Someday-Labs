// ─────────────────────────────────────────────────────────────
// SPEECH — streaming capture via Web Speech API.
// Emits interim results continuously so interpretation (and the
// world) updates *while* the user is still talking.
// ─────────────────────────────────────────────────────────────

export type SpeechEvent =
  | { type: 'interim'; text: string }
  | { type: 'final'; text: string }
  | { type: 'start' }
  | { type: 'end' }
  | { type: 'error'; error: string };

type Listener = (e: SpeechEvent) => void;

interface SR extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: any) => void) | null;
  onstart: (() => void) | null;
}

export class SpeechEngine {
  private rec: SR | null = null;
  private listeners = new Set<Listener>();
  private wantListening = false;
  private restarting = false;

  static supported(): boolean {
    return !!(window as any).SpeechRecognition || !!(window as any).webkitSpeechRecognition;
  }

  on(l: Listener) { this.listeners.add(l); return () => this.listeners.delete(l); }
  private emit(e: SpeechEvent) { this.listeners.forEach((l) => l(e)); }

  get listening() { return this.wantListening; }

  start() {
    if (!SpeechEngine.supported()) { this.emit({ type: 'error', error: 'unsupported' }); return; }
    this.wantListening = true;
    if (this.rec) return;
    const Ctor = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    const rec: SR = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onstart = () => this.emit({ type: 'start' });
    rec.onresult = (e: any) => {
      let interim = '', final = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript;
        else interim += r[0].transcript;
      }
      if (interim) this.emit({ type: 'interim', text: interim });
      if (final) this.emit({ type: 'final', text: final.trim() });
    };
    rec.onerror = (e: any) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.wantListening = false;
        this.emit({ type: 'error', error: 'mic-denied' });
      }
      else if (e.error !== 'no-speech' && e.error !== 'aborted')
        this.emit({ type: 'error', error: e.error });
    };
    rec.onend = () => {
      this.rec = null;
      // Chrome stops recognition after silence — restart to keep the mic alive
      if (this.wantListening && !this.restarting) {
        this.restarting = true;
        setTimeout(() => { this.restarting = false; if (this.wantListening) this.start(); }, 120);
      } else {
        this.emit({ type: 'end' });
      }
    };
    this.rec = rec;
    try { rec.start(); } catch { /* already started */ }
  }

  stop() {
    this.wantListening = false;
    try { this.rec?.stop(); } catch { /* noop */ }
    this.rec = null;
    this.emit({ type: 'end' });
  }

  toggle() { if (this.wantListening) this.stop(); else this.start(); }
}
