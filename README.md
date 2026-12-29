# Nwoke — AI Workspace and Business Management

Nwoke is a Next.js application for personal notes, collaborative business workspaces, and cash-basis finance tracking. It uses Clerk, Prisma with PostgreSQL (including Neon), Gemini, TipTap, and Liveblocks.

## Current features

- **Notes:** rich-text editing, autosave, favorites, folders, archive and trash, version history, share links, comments, and Liveblocks collaboration.
- **Business Hub:** multiple workspaces, member invitations and roles, projects, tasks, priorities, assignees, milestones, and project-linked notes.
- **Finance:** personal and business-scoped accounts, categories, income and expense transactions, budgets, project-linked transactions and project performance reports, transaction comments and audit history, receipt uploads, AI-assisted bank statement import (PDF, CSV, TSV) with review and duplicate protection, dashboard, cash-basis P&L and cash-flow reports, CSV export, and print-to-PDF.
- **Access and data safety:** Clerk authentication, server-side validation, workspace authorization, pagination, decimal money fields, and Prisma migrations.

## Known scope limits

Receipt uploads accept PDF, JPEG, PNG and WebP files up to 5 MB. When configured, new receipts use Cloudinary raw authenticated assets and time-limited download URLs; old PostgreSQL receipts remain readable until the backfill script moves them. Without Cloudinary settings, Nwoke keeps the existing database storage path so uploads continue to work during setup. Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` to move receipt bytes off Neon. Finance exports CSV and the reports page uses the browser's Print / Save PDF flow. Project reports show lifetime cash-basis income, expenses, net, task progress and milestone completion, with currencies kept separate. The P&L does not provide accrual accounting or tax advice.

Bank statement imports send the uploaded statement to Gemini for extraction. Nwoke does not retain the source statement; only transactions the user selects are saved, with duplicate protection and transaction audit entries. Transfers between a user's own accounts are identified for review because Finance currently records income and expenses only.

## Requirements

- Node.js 20.9 or newer
- PostgreSQL / Neon database
- Clerk application
- Gemini API key
- Liveblocks account and keys for real-time collaboration

## Local setup (PowerShell)

```powershell
cd C:\path\to\Nwoke
npm install
Copy-Item .env.example .env
notepad .env
npx prisma generate
npx prisma migrate deploy
npm run dev
```

Set `DATABASE_URL`, `DIRECT_URL`, Clerk keys, `GEMINI_API_KEY`, and the Liveblocks values in `.env`. For Neon, use the pooled connection string for `DATABASE_URL` and the direct connection string for `DIRECT_URL`. Keep `.env` private; never commit service credentials.

`AI_REQUESTS_PER_MINUTE` defaults to 10 requests per signed-in user per minute and is enforced through the shared PostgreSQL database, so it applies across app instances.

`prisma migrate deploy` applies the checked-in migration history. Review and back up an existing production database before applying migrations. Do not use `prisma db push` as a production migration process.

For an existing production database, set the Cloudinary values, then apply the schema migration and scale indexes before deploying the new application:

```powershell
npx prisma generate
node --env-file=.env .\scripts\apply-scale-indexes.mjs
npx prisma migrate deploy
```

The index script uses `DIRECT_URL` and PostgreSQL concurrent index builds so normal writes can continue. After deploying the new application, move existing receipt bytes out of PostgreSQL with:

```powershell
node --env-file=.env .\scripts\migrate-receipts-to-cloudinary.mjs
```

The receipt backfill is resumable: it keeps the PostgreSQL copy until a Cloudinary upload succeeds and the attachment row is updated. Receipt assets use authenticated delivery; Nwoke authorizes each request before returning a short-lived download URL.

## Main routes

- `/workspace/notes` — notes
- `/workspace/favorites` — favorite notes
- `/workspace/folders` — folders
- `/workspace/trash` — deleted notes
- `/workspace/business` — business workspaces and projects
- `/workspace/finance` — finance dashboard
- `/workspace/finance/reports` — reports and print-to-PDF
- `/share/[token]` — shared note access

## Verification

```powershell
npm test
npm run lint
npm run build
```
