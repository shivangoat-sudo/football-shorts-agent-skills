---
title: Touchline Video Engine
emoji: ⚽
colorFrom: green
colorTo: blue
sdk: gradio
sdk_version: 5.49.1
python_version: "3.12.12"
app_file: app.py
pinned: false
startup_duration_timeout: 30m
---

# Touchline Video Engine

A self-managed Gradio/ZeroGPU Space that runs the open Wan2.1-T2V-1.3B Diffusers weights. This is Touchline's own inference code, not a call to a third-party video-generation Space.

## Deploy

1. In Touchline, paste a Hugging Face token with write access and click **Maak mijn eigen Video Engine aan**. The app creates the public Gradio Space and uploads these files automatically.
2. The account must be allowed to provision ZeroGPU hardware. If Hugging Face rejects the hardware request on a free account, a ZeroGPU community grant or an eligible paid plan is required. Do not continue with CPU-only hardware: Wan video generation is not practical on the free CPU tier.
3. Wait for the Space build and model download to finish. The Space ID is saved in Touchline; subsequent generation stays inside the Touchline interface.

The model weights are downloaded from the public Wan-AI model repository at first startup. The Space runs inference; Touchline handles project planning, clip assembly and final publishing.

## Constraints

- Wan2.1 T2V 1.3B, text-to-video, 480p landscape.
- Experimental short clips; initial profile uses 41 frames (about 2.7 seconds at 15 fps) and 8 denoising steps. Each scene is approximately 2.7 seconds; three scenes produce roughly 8.2 seconds. The GPU function reserves up to 90 seconds per scene to keep three scenes within the documented 5-minute free quota. Generation time and successful completion are not guaranteed.
- Hugging Face documents 5 GPU minutes per 24-hour quota window for free users invoking ZeroGPU Spaces. This is separate from permission to create/host your own ZeroGPU Space; free accounts may need a community grant to provision ZeroGPU hardware. Queueing and quota can limit output.
- ZeroGPU currently requires Gradio Spaces. This is infrastructure hosting our code, not an external video-generation API.
- No audio generation in this first version.

Model card: https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers
