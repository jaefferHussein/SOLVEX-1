# SOLVEX

**Daily Rollout Reports for DHL IROs**

You choose who went out. SOLVEX sends each person a questionnaire in Telegram, works out which IRO they visited, writes one report per person per location, and sends the PDFs to your manager after you approve them.

## Try it on a computer

You need Node.js 20.9 or newer and Docker.

1. `npm install`
2. `npx supabase start -x studio,imgproxy,edge-runtime,logflare,vector` (it prints the addresses and keys)
3. Copy `.env.example` to `.env.local` and fill in the first two parts.
4. `npm run create-admin -- you@example.com "Jaeffer"` (it prints your password once)
5. `npm run dev`, then open http://localhost:3000

Without other keys, Telegram and email are **SIMULATED**. Use the **Simulator** page to answer as a team member.

## Put it online

1. **Supabase:** create a project. Run `npx supabase login`, `npx supabase link` and `npx supabase db push`. In Authentication, turn off new user sign-ups.
2. **Hosting:** put this code in a private GitHub repository and import it in Vercel. Copy every value from `.env.example` into the project's environment variables. Use the *Transaction pooler* address for `DATABASE_URL`.
3. **Your login:** run `npm run create-admin` with the online values in `.env.local`.
4. **Retries:** something must open `/api/worker` every minute, or failed messages are only retried when somebody uses the app. In Supabase, enable `pg_cron` and `pg_net`, then run this in the SQL editor with your own address and secret:

   ```sql
   select cron.schedule('afors-worker', '* * * * *', $$
     select net.http_get('https://YOUR-APP/api/worker', headers := '{"Authorization": "Bearer YOUR_CRON_SECRET"}'::jsonb, timeout_milliseconds := 55000)
   $$);
   ```

   On a normal server, run `npm run worker` instead.

### Telegram

1. In Telegram, open **@BotFather**, send `/newbot`, and copy the token and username.
2. Set the three `TELEGRAM_` values, deploy, then run `npm run telegram:webhook`.
3. In **Team Members**, copy the invite link for each person and send it to them. They must press Start once.
4. In **Settings**, press **Send a test**.

### WhatsApp (off by default)

SOLVEX uses Telegram only. To show WhatsApp in the app, set `WHATSAPP_ENABLED=true` and deploy again.

Start early: Meta has to check your business and approve the templates.

1. At developers.facebook.com create a Business app, add WhatsApp and register a phone number that is not used in the WhatsApp app.
2. Create a permanent System User token and set the four `WHATSAPP_` values.
3. Set the webhook to `https://YOUR-APP/api/webhooks/whatsapp`, enter your verify token, and subscribe to `messages`.
4. Create these templates in English (`en`), category Utility:

   | Name | Body | Quick reply button |
   |---|---|---|
   | `afors_start` | Hello {{1}}. Please report your {{2}} visit for {{3}}. It takes about 5 minutes. Press Start when you are ready. | Start |
   | `afors_continue` | Hello {{1}}. Your visit report is not finished yet. Press Continue to go on where you stopped. | Continue |
   | `afors_clarify` | Hello {{1}}. There is a question about your report: {{2}} Press Answer, then type your reply. | Answer |
   | `afors_notice` | SOLVEX update: {{1}} Open SOLVEX for details. | none |

5. In **Settings**, press **Send a test**. It becomes Verified when Meta reports the delivery.

### AI and email

- **Reports are free:** `lib/writer.ts` writes them from the answers with fixed sentences. No AI is needed.
- **AI (optional, paid):** set `ANTHROPIC_API_KEY` to let Claude word the reports instead. The default model keeps request data for 30 days under Anthropic's policy.
- **Email:** set `SMTP_URL` and `EMAIL_FROM` from your email provider.

### Link for the manager

On **Send to manager**, press **Create link** and pass the link on yourself. It opens approved reports without a login, works for 30 days, and can be turned off. If a report changes, the link hides it until you approve and share it again.

## Tests

| Command | What it checks |
|---|---|
| `npm run test:unit` | Questions, IRO matching, provider formats, AI safety rules |
| `npm run test:db` | The whole workflow against a local database, including simultaneous submissions |
| `npm run build && npm run test:e2e` | The full day in a real browser, with email to a local mailbox |

The database and browser tests **erase data**, so they refuse to run on anything except a local database.

## Where things are

- `lib/engine.ts`: question rules shared by all channels
- `lib/matching.ts`: recognising an IRO
- `lib/conversation.ts`: chat messages
- `lib/completion.ts`: "all reports received"
- `lib/share.ts`: private links for the manager
- `lib/report.ts`, `lib/ai.ts`, `lib/pdf.tsx`, `lib/deliver.ts`: reports, approval and sending
- `supabase/migrations`: database tables and security rules
