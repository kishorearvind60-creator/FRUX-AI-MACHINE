FRUX Prompt Fixer API

Deploy
  npm i -g vercel
  vercel login
  vercel env add FRUX_BACKEND_URL production
  vercel env add FRUX_API_KEY production      (optional, makes the API private)
  vercel --prod

FRUX_BACKEND_URL is the full stream URL from your terminal app.py (API_URL).
It lives only in Vercel environment variables, never in the code.

Endpoints
  GET /api/frux-improve?prompt=...&model=claude&mode=coding&style=system&context=...
  GET /api/frux-improve?prompt=...&format=text
  GET /api/frux-models
  GET /
  Same paths also work as /frux/improve and /frux/models

If FRUX_API_KEY is set, send header X-Frux-Key or add &key=YOUR_KEY
