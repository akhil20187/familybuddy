// Sending email: to a family when their Family Buddy is ready, and to us when someone signs up.

export type Email = { to: string; subject: string; text: string };

export interface Mailer {
  send(email: Email): Promise<void>;
}

/** Resend (resend.com). `from` must be on a domain verified there, like "Family Buddy <hello@fambuddy.app>". */
export function resendMailer(opts: { apiKey: string; from: string; apiUrl?: string }): Mailer {
  return {
    async send(email) {
      const res = await fetch(opts.apiUrl ?? "https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from: opts.from, to: [email.to], subject: email.subject, text: email.text }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(`Resend said: ${data.message ?? `HTTP ${res.status}`}`);
      }
    },
  };
}

/** No email service set up (while trying it out): the email is printed in the log instead. */
export function logMailer(): Mailer {
  return {
    async send(email) {
      console.log(`--- Email to ${email.to}: ${email.subject}\n${email.text}\n---`);
    },
  };
}

export function readyEmail(to: string, familyName: string, link: string, address: string): Email {
  return {
    to,
    subject: "Your Family Buddy is ready",
    text: `Hello,

Your family's own Family Buddy is ready.

Open this link to set it up. It works once: you'll pick your name and a password, and you'll be the family's admin.

${link}

After that, Family Buddy lives at ${address}. On your phone, open it and choose "Add to Home Screen". Then open Invites in the app to bring in the rest of the family.

Everything you put in is kept in ${familyName}'s own Family Buddy, separate from every other family.

The Family Buddy team`,
  };
}

export function newLinkEmail(to: string, link: string, address: string): Email {
  return {
    to,
    subject: "A new sign-in link for your Family Buddy",
    text: `Hello,

Here's a new link to get back into your family's Family Buddy as the admin.

${link}

It works once: you'll pick a new password, and you'll be signed in. Your family's chats, lists and everything else stay as they were. Your username is still admin.

After that, sign in at ${address} with your username and new password.

If you didn't ask for this, you can ignore this email: nothing changes until the link is used.

The Family Buddy team`,
  };
}

export function declinedEmail(to: string): Email {
  return {
    to,
    subject: "About your Family Buddy sign-up",
    text: `Hello,

Thanks for signing up for Family Buddy. We're starting small, so we can't make yours just yet. We'll write again when there's room.

The Family Buddy team`,
  };
}
