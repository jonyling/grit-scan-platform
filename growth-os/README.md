# Bradbury Growth OS

Fictional SI-readiness prototype, version 2. The page keeps its own scripted reflection questions and audit keys. After a focus is saved, the practice stages use that objective. The four stages are Sort the raw notes, Check ownership and proof, Draft BLUF plus DAO minutes, and Tighten into plain English. Frame and constrain comes first. A person names the check, the hard constraint, and the drafting task. Sort, Check, Draft, and Tighten follow. Each stage shows the raw notes for one practice case. The cases get messier as you move down the list. A stage is done only after a pass. The fifth miss shows a stored answer for that case. A passed plain note becomes the baseline, and the next case becomes the review. When no OpenAI key is set, Check this attempt returns a sample note and does not call a model. **Check this attempt** sends one attempt, with that saved focus and the chosen case, to a server route. A miss names the checklist item and the next edit. A rewrite of that case appears in the copilot panel only on the fifth miss.

The route reads `process.env.OPENAI_API_KEY`. When that variable is unset, the route returns a labeled sample note and does not call a model. The key is never written into the page.

Browser data stays in `localStorage`. This app does not use a database.

```bash
cd growth-os
npm install
npm run dev
```

Open http://127.0.0.1:8791/ . On this machine the signed-in viewer is simulated. Choose Sort notes, write an attempt of at least 30 characters, and press **Check this attempt**.

`vercel.json` pins the Next.js framework. `/api/*` is one App Router handler at `app/api/[...path]/route.js`. The page is served by `app/route.js`, not as a public file.
