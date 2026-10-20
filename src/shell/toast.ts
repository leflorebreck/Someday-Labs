// Toast bus — pure TS so kit.tsx can keep exporting only components.

export interface ToastMsg {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  tone?: 'ok' | 'warn' | 'err';
}

let toastSeq = 0;
const subs = new Set<(t: ToastMsg) => void>();

export function toast(text: string, opts?: { action?: ToastMsg['action']; tone?: ToastMsg['tone'] }) {
  const t = { id: ++toastSeq, text, ...opts };
  subs.forEach((f) => f(t));
}

export function subscribeToasts(f: (t: ToastMsg) => void): () => void {
  subs.add(f);
  return () => { subs.delete(f); };
}
