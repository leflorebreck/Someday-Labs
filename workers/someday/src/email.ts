// ─────────────────────────────────────────────────────────────
// EMAIL — the seam between auth and a real sender. Only the
// interface is a contract; which provider sits behind it is the
// founder's pick (Resend, Mailgun, Postmark, SES — all are one
// fetch away from a worker).
//
//   EMAIL_MODE=log      → LogMailer (default, works offline —
//                         the magic link prints to wrangler dev
//                         / tail logs; pair with DEV_AUTH_LINK=1
//                         to also return it in the response)
//   EMAIL_MODE=<other>  → not implemented yet — honest error,
//                         never a silent skip. Add a sender here
//                         when the founder picks a provider.
// ─────────────────────────────────────────────────────────────

export interface EmailSender {
  /** mode reported back through MagicLinkResult. */
  readonly mode: 'email' | 'log';
  sendMagicLink(to: string, link: string): Promise<void>;
}

export class LogMailer implements EmailSender {
  readonly mode = 'log' as const;
  async sendMagicLink(to: string, link: string): Promise<void> {
    // Visible in `wrangler dev` output and `wrangler tail`.
    console.log(`[someday-auth] magic link for ${to}: ${link}`);
  }
}

/** Provider senders go here — e.g.
    class ResendMailer implements EmailSender {
      constructor(private key: string) {}
      readonly mode = 'email' as const;
      async sendMagicLink(to: string, link: string) {
        await fetch('https://api.resend.com/emails', { ... });
      }
    }
*/

export function mailerFor(env: { EMAIL_MODE?: string }): EmailSender | null {
  const mode = env.EMAIL_MODE ?? 'log';
  if (mode === 'log') return new LogMailer();
  // No provider configured — return null so the caller can say
  // 'email not configured' honestly instead of dropping the mail.
  return null;
}
