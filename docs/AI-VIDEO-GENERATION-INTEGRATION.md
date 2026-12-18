# Touchline AI Video Studio — gratis ZeroGPU-integratie

## Doel

De gebruiker bouwt een project in de bestaande Touchline-interface en start daar de videoproductie. Er is geen Colab-export, lokale AI-GPU, handmatige MP4-import of aparte YouTube-uploader.

## Huidige engine

- Publieke Hugging Face Space: [multimodalart/self-forcing](https://huggingface.co/spaces/multimodalart/self-forcing).
- Model: Self-Forcing op basis van Wan 2.1 T2V 1.3B.
- Aanroep: Gradio JavaScript Client, endpoint `/video_generation_handler_streaming`.
- De engine genereert tekst-naar-video. Iedere scène wordt als een afzonderlijke clip van ongeveer 9,6 seconden aangevraagd.
- De Space levert MPEG-TS-fragmenten. De browser haalt die fragmenten op en gebruikt FFmpeg.wasm om ze samen te voegen tot één MP4.
- De MP4 wordt als `ExportedShortResult` aan de bestaande YouTube-publicatiestap doorgegeven. Publiceren blijft een afzonderlijke, expliciete actie.

## Gratis gebruik en quota

Hugging Face documenteert op dit moment 5 minuten dagelijkse ZeroGPU-quota voor een geauthenticeerd gratis account en 2 minuten voor anonieme bezoekers. De actuele quota en wachtrijen kunnen veranderen. De quota reset volgens de documentatie 24 uur na het eerste GPU-gebruik, niet noodzakelijk om middernacht. Hugging Face kan daarnaast request-limieten toepassen; een Hugging Face-medewerker noemde eerder drie ZeroGPU-runs per dag voor gratis accounts. De engine reserveert volgens de bijbehorende openbare demo ongeveer 90 GPU-seconden per generatie. Touchline beperkt daarom een project tot maximaal drie scènes (ongeveer 30 seconden) en vraagt voor meerdere scènes een gratis Hugging Face read-token. Drie scènes zijn een bovengrens, geen gegarandeerde dagelijkse productiecapaciteit.

Bronnen:
- https://huggingface.co/docs/hub/en/spaces-api-endpoints
- https://huggingface.co/docs/hub/spaces-zerogpu
- https://huggingface.co/spaces/aloka307/fast-video-lab

## Beperkingen — expliciet

- Gratis gedeelde GPU's zijn niet gegarandeerd beschikbaar; een Space kan in de wachtrij staan, pauzeren of zijn API wijzigen.
- De huidige route maakt maximaal drie clips van circa 9,6 seconden per project. Langere video's zijn niet beschikbaar in deze gratis integratie.
- Het model produceert 480p-landscape. Voor 9:16 wordt het beeld bij de MP4-export gecentreerd bijgesneden; dit kan beeldinformatie aan de zijkanten verliezen.
- De huidige route genereert geen audio, spraak, muziek of lipsync.
- Referentiebeelden, image-to-video en gegarandeerde karakterconsistentie zijn niet ondersteund. Personagebeschrijvingen kunnen wel als tekst in prompts worden opgenomen.
- De FFmpeg-stap draait als WebAssembly in de browser. De laptop doet dus geen AI-inferentie, maar verwerkt de ontvangen clips wel voor de MP4-export.
- De Hugging Face-token wordt alleen in React-geheugen gehouden en rechtstreeks aan Hugging Face doorgegeven. Touchline slaat de token niet op en stuurt hem niet naar de eigen server.
- Prompts en gegenereerde clips worden naar de publieke Hugging Face Space gestuurd. Zet geen vertrouwelijke of persoonlijke informatie in prompts.
- De token moet alleen leesrechten hebben. Plak hem niet in chat, broncode, GitHub of Netlify-variabelen.

## Beveiliging en publicatie

- Geen Hugging Face-token in de repository of frontend-build.
- Geen worker-token, Firebase-token of API-key in de code.
- Geen Colab-runtime, tunnel of verborgen GPU-worker.
- De bestaande YouTube OAuth, kanaalbevestiging en uploadbeveiliging blijven ongewijzigd.
- De output wordt pas naar YouTube gestuurd na de bestaande expliciete bevestiging.

## Teststatus

Een succesvolle TypeScript-build controleert alleen de integratiecode. De externe Space moet apart live worden getest om te bevestigen dat de endpoint, quota, streamingbestanden en FFmpeg-export op dat moment werken. De feature mag pas als end-to-end geverifieerd worden aangeduid nadat een echte MP4 is gegenereerd en in de bestaande publicatiestap is aangekomen.
