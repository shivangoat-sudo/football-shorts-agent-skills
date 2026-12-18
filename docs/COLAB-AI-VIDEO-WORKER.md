# Touchline AI Video — interactieve Colab-workflow

## Waarom geen Colab-worker of tunnel?

Google Colab managed runtimes verbieden onder meer file hosting, media serving, andere webservices die niet direct bij interactief compute horen, remote proxies en het draaien van distributed workers. Gebruik Colab daarom niet als een publieke API-server of verborgen GPU-worker. Deze repository start geen FastAPI-service, tunnel, cloudflared-proxy of achtergrondworker op Colab.

Officiële regels: https://research.google.com/colaboratory/faq.html

## Workflow

1. Open Touchline Studio → AI Video Studio.
2. Maak je prompt en scène-tijdlijn. De huidige gratis notebook ondersteunt alleen 9:16 en 16:9.
3. Klik **Download project voor Colab** om een JSON-projectbestand te exporteren.
4. Open `notebooks/Touchline_AI_Video_Worker.ipynb` in Google Colab.
5. Kies Runtime → Change runtime type → GPU. GPU-toegang is niet gegarandeerd.
6. Voer de notebookcellen interactief uit en upload het JSON-project wanneer daarom wordt gevraagd.
7. Wan 2.1 T2V 1.3B genereert de scènes; FFmpeg monteert ze tot een MP4 en controleert de duur en decodeerbaarheid.
8. Download de MP4 en render-manifest uit Colab.
9. Ga terug naar Touchline Studio en klik **Importeer gegenereerde MP4**.
10. Controleer de preview in de bestaande YouTube-publicatiestap. Publiceren blijft een afzonderlijke actie met de bestaande expliciete bevestiging.

## Huidige modelgrenzen

- Model: Wan 2.1 T2V 1.3B (tekst-naar-video).
- Resolutie: 480p.
- Beeldverhoudingen: 9:16 en 16:9.
- Maximaal 5 seconden per modelclip; meerdere clips worden op de gevraagde tijdlijn gemonteerd.
- Geen referentiebeelden, image-to-video, consistente karakter-lock, spraak, muziek of lipsync.
- Video's tot 300 seconden kunnen als timeline worden aangevraagd, maar langere renders kunnen de beschikbare Colab-sessie of GPU-quota overschrijden.
- Colab is tijdelijk. Download je output direct; vertrouw niet op blijvende opslag of gegarandeerde GPU-beschikbaarheid.

## Belangrijke veiligheid

- Geen worker-token, Firebase-token, API-key of tunnel-URL nodig.
- Geen Colab-webserver of publieke endpoint.
- MP4-import blijft lokaal in de browser en gebruikt de bestaande publisher; YouTube uploadt pas na expliciete bevestiging.
- De huidige MP4-import controleert containerheader, browserleesbare videometadata en bestandsgrootte. De notebook voert ffprobe en een volledige FFmpeg-decodetest uit voordat de output wordt aangeboden.
