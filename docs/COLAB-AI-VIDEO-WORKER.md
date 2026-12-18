# Touchline AI Video — Colab worker

## Starten

1. Open `notebooks/Touchline_AI_Video_Worker.ipynb` in Google Colab.
2. Selecteer Runtime → Change runtime type → **T4 GPU**.
3. Voer de cellen van boven naar beneden uit.
4. De eerste keer wordt Wan 2.1 T2V 1.3B gedownload. Dit kan meerdere GB aan opslag en GPU-geheugen vragen.
5. Kopieer de tijdelijke HTTPS-URL en de worker-token naar Netlify:
   - `AI_VIDEO_WORKER_URL` = de Cloudflare trycloudflare HTTPS-URL.
   - `AI_VIDEO_WORKER_TOKEN` = de token uit de notebook.
6. Laat de Colab-runtime open. Stop de runtime wanneer je klaar bent; de URL, jobs en gegenereerde bestanden zijn tijdelijk.

## Wat deze worker kan

- Wan 2.1 T2V 1.3B, tekst-naar-video.
- 480p portrait (9:16) of landscape (16:9).
- Scènes van maximaal 5 seconden; meerdere clips worden met FFmpeg samengevoegd.
- Eén generatie tegelijk, jobstatus, annuleren, MP4-output, ffprobe-metadata en SHA-256.
- Worker-token-authenticatie, eigenaarsscope op jobs, idempotency en ondertekende tijdelijke download-URL's.

## Eerlijke beperkingen

- Dit is een **tijdelijke, handmatig gestarte Colab-worker**, geen permanente gratis hosting. Colab kan sessies beëindigen, GPU-toegang beperken of resources niet beschikbaar stellen.
- De gratis 1.3B-modelkwaliteit en snelheid zijn beperkt; 480p is geen Full HD. Lange video's kunnen veel tijd kosten en kunnen de runtime-limiet overschrijden.
- Referentieafbeeldingen, vaste personage-identiteit, image-to-video, audio/spraakgeneratie en lipsync zijn niet geïmplementeerd. De worker weigert personage-referenties in plaats van ze stilzwijgend te negeren.
- Jobs en idempotencygegevens staan in RAM; runtime-stop betekent verlies. Bewaar MP4's lokaal zodra ze klaar zijn.
- Gebruik geen publieke of gedeelde worker-token. Zet de token uitsluitend in de server-side Netlify environment; nooit in een `VITE_`-variabele.
- Zet `AI_VIDEO_WORKER_URL` en `AI_VIDEO_WORKER_TOKEN` leeg zodra de sessie is gestopt. Een verlopen tunnel kan anders als onbereikbare worker worden getoond.

## Worker API

De worker implementeert het contract dat `server/aiVideo/workerClient.ts` verwacht:
- `GET /v1/capabilities`
- `POST /v1/jobs`
- `GET /v1/jobs/{id}`
- `DELETE /v1/jobs/{id}`
- `GET /v1/output/{id}?exp=...&sig=...` (HMAC ondertekende download)

De Node/Netlify API blijft verantwoordelijk voor Firebase ID-tokenvalidatie. De worker accepteert uitsluitend de gedeelde server-token en behandelt de Firebase UID als eigenaarssleutel die door de beveiligde API wordt doorgegeven.

## Netlify

Voeg de twee server-side environment variables toe via Site configuration → Environment variables. Herdeploy na het instellen. Gebruik nooit `VITE_AI_VIDEO_WORKER_TOKEN`.
