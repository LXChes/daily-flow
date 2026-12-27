# Daily Flow reminder server

A small free Cloudflare Worker that sends Daily Flow's morning brief and urgent reminders to the web app when it is closed.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/LXChes/daily-flow/tree/main/reminder-server)

1. Press the button, sign in to (or create) a free Cloudflare account, and accept the defaults.
2. Open the finished `...workers.dev` address and press **Copy address**.
3. In Daily Flow, opened from the Home Screen: **Settings → Reminders**, paste, **Turn on reminders**.

**In plain English:** the phone scrambles each reminder before sending it here. This server knows when to buzz, not what about.

Technical: one Durable Object per device (named by a 256-bit token made on the phone) holds the push endpoint, times and
RFC 8291 ciphertext, and wakes by alarm. VAPID keys are generated on first use. If the app moves to another address, change `SITE`.
