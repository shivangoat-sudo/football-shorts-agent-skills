---
title: Touchline Video Engine
emoji: ⚽
colorFrom: green
colorTo: blue
sdk: gradio
sdk_version: 5.49.1
python_version: 3.10
app_file: app.py
pinned: false
---

# Touchline Video Engine

A self-managed Gradio/ZeroGPU Space that runs the open Wan2.1-T2V-1.3B Diffusers weights. This is Touchline's own inference code, not a call to a third-party video-generation Space.

## Deploy

1. Create a new **Gradio** Space on Hugging Face and select **ZeroGPU** hardware.
2. Copy the contents of this folder into that Space repository.
3. Keep the Space public for the free ZeroGPU tier. Do not put private material in prompts.
4. Add the Space URL in Touchline's Video Engine settings.

The model weights are downloaded from the public Wan-AI model repository at first startup. The Space runs inference; Touchline handles project planning, clip assembly and final publishing.

## Constraints

- Wan2.1 T2V 1.3B, text-to-video, 480p landscape.
- Experimental short clips; initial profile uses 41 frames (about 2.7 seconds at 15 fps) and 8 denoising steps to fit shared free compute more realistically. Generation time and successful completion are not guaranteed.
- Hugging Face ZeroGPU free accounts currently receive 5 GPU minutes per 24-hour quota window. Queueing and quota can limit output.
- ZeroGPU currently requires Gradio Spaces. This is infrastructure hosting our code, not an external video-generation API.
- No audio generation in this first version.

Model card: https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers
