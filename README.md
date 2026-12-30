# Proof

Plan an Instagram post, see it on a copy of your profile, and let a few invited friends weigh in.

- **Workshop:** import photos and videos, build single posts or carousels, crop, write the caption.
- **Preview:** see a post as it will look, with up to 20 photos and videos to swipe and its song playing.
- **Stories:** plan them the same way and play them from the ring around your profile photo.
- **Feed:** your profile with planned posts above your real ones. Drag to rearrange, style highlight icons, switch between light and dark.
- **People:** one private link per friend. They can suggest and comment. Nothing changes until you accept it.
- **Second Eye:** fixed rules that run on your device and explain each tip. No AI model and no credits.

"Proof" is a working name. To change it, search for `Proof` in `src/`.

## Run it on this computer

Needs Node 22 or later.

```bash
npm install
npm run dev
```

Open http://localhost:3000 and sign in with `proof`. That passphrase only works locally. Photos and data stay in `.data/`; delete the folder to start over.

## Put it online

It runs on Vercel, with a Neon database and a **private** Vercel Blob store connected to the project.

1. Link the folder: `npx vercel@latest link`
2. Add the database: `npx vercel@latest integration add neon -e production --no-env-pull`. The last part matters: without it, running the app on this computer would use your real data.
3. Add photo storage: `npx vercel@latest blob create-store proof-photos --access private -e production`
4. Set your passphrase: `npm run setup:secrets`. You type it in the terminal, hidden. Only its hash is sent.
5. Deploy: `npx vercel@latest deploy --prod`. Database changes are applied during the production build.

To change the passphrase, repeat steps 4 and 5. This signs out every device you use; friends stay signed in.

### Two copies

Each copy has one owner and one Instagram, with its own project, database, photo store and passphrase. The two share nothing except this code.

| Copy | Vercel project |
|---|---|
| First | `proof` (this folder is linked to it) |
| Second | `proof-2` |

- Update both: `npm run deploy:all`
- Change the second passphrase: `npm run setup:secrets -- proof-2`, then `npm run deploy:all`

| Setting | What it's for |
|---|---|
| `DATABASE_URL` | Added by Neon |
| `BLOB_READ_WRITE_TOKEN` | Added by Vercel Blob |
| `OWNER_PASSPHRASE_HASH`, `AUTH_SECRET`, `CRON_SECRET` | Added by `npm run setup:secrets` |

Keep `AUTH_SECRET` the same. Replacing it signs everyone out, and Instagram has to be connected again.

## Costs

Photos are resized on the device before upload. Videos can be in any format, up to 350 MB each. Ones every device can play are kept as they are, minus the place they were filmed. The rest, and any over 200 MB, are converted to MP4 on the server with FFmpeg, which takes up to 5 minutes. Either way they fill storage much faster than photos. The app stops accepting both at 5 GB, or 250 MB per friend. Storage is billed through your Vercel plan. The database checks slow down and then stop when the app sits idle, so the free tier can sleep.

## Bring in posts you've already shared

**From screenshots (works with private accounts).** In the Instagram app, open your own profile. Screenshot the top for your highlights, sliding them along and taking another if they run off the side. For posts, screenshot the grid, scrolling a little less than a full screen between shots. In the app, go to **Feed → From screenshots** and choose them all, in any order. **New highlight → Add from a screenshot** opens the same thing.

Posts and highlights are cut out on the device, overlaps are joined, and anything already here is skipped. Only complete rows with nothing over them are read, and the pictures are as sharp as the screenshot, which is enough for the grid. Highlight names are read on the device too, by Tesseract. Its files (about 7 MB, fetched the first time there are names to read) are served from this site: `scripts/reader.mjs` copies them into `public/reader` after every `npm install`. Check the names before adding, and type any emoji yourself.

**With a key (public accounts only).** **People → Instagram → Connect a public account** syncs through Instagram's official API. It needs a Creator or Business account, which Instagram requires to be public. Access is read-only, and the key renews itself weekly.

## Songs

Search and 30-second previews come from Apple's public song search, asked straight from the device. It's free and needs no key, and allows about 20 searches a minute. Apple picks which 30 seconds you hear, so "Part to use" is a note to yourself. Only links are stored, never audio. Apple's terms allow these clips for promoting the song, played from their servers, next to a store link and a credit, so keep both if you change that screen.

Instagram doesn't let other apps attach music. The song is shown when you tap **Post it**, and you add it there by hand.

## Work on it

```bash
npm test            # rules, permissions, suggestions, Instagram sync
npm run test:e2e    # builds, then runs phone and laptop browsers
npm run lint
npm run db:generate # after editing src/db/schema.ts
```

Every change, from anyone, is one of the actions in `src/lib/actions.ts` and goes through `perform` in `src/lib/apply.ts`, which decides who may do what. A suggestion is a stored action; accepting it runs the same code your own edit would.

Gradient adapted from Scumble by GetLayers. Typeface: General Sans, from Fontshare.
