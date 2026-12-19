# Touchline Video Studio — long-form code renderer

## Active implementation

The active studio is a browser-based code renderer. It does not call a third-party video-generation service, does not require Hugging Face credentials, and does not use a remote GPU. The user's browser draws a persistent stylised football stadium scene to a canvas, records that canvas, then converts the recording to MP4 with FFmpeg.wasm.

## Supported project settings

- Duration presets: 00:30, 01:00, 02:00, 03:00, 04:00, 05:00, 06:00, 07:00 and 08:00.
- Aspect ratios: 16:9 and 9:16.
- Output canvas: 854x480 landscape or 480x854 portrait.
- Frame rate: 18 fps.
- MP4 encoding: H.264, silent, browser-side FFmpeg.
- Timeline: continuous beats of at most 30 seconds; the final beat may be shorter.
- Continuity: locked wide camera, one stadium environment, fixed visual style, subtle slow camera drift, and short fades on editorial overlays. No random shot/camera cuts.

## Honest quality boundary

This is a deterministic, stylised 2D football/stadium animation rendered from code. It is not photorealistic AI-generated match footage. The current renderer does not create realistic individual footballers, exact real-world stadiums, generated voice, commentary, sound effects or music. A production brief currently supplies the editorial text and story context; it does not cause a generative model to invent arbitrary realistic scenes.

A truly photorealistic eight-minute generative video with strong identity and shot continuity requires substantial video-model inference and compute. It cannot be promised at zero cost using a free shared GPU. The previous Wan/ZeroGPU path remains experimental and is not the active long-form renderer.

## Runtime and browser requirements

- Canvas recording is real-time: an eight-minute output takes at least approximately eight minutes, plus MP4 conversion.
- Keep the Touchline tab open and in the foreground. Browser background throttling can interrupt or slow capture.
- Browser must support Canvas captureStream and MediaRecorder WebM recording.
- FFmpeg.wasm is loaded from jsDelivr and converts the WebM recording to H.264 MP4. This means the browser does perform rendering and transcoding work; it does not perform AI inference.
- Long renders require available RAM and CPU. Low-memory devices may fail during the final conversion. The renderer reports errors instead of claiming a successful export.
- Output has no audio track in this version.

## Publishing

The MP4 is passed to the existing Touchline export/publishing handoff. YouTube upload remains a separate action and requires the user's explicit confirmation. No automatic publishing is performed by the renderer.

## Test status

Pure timeline tests validate the eight-minute cap, contiguous beat boundaries, aspect-ratio dimensions and time formatting. CI build and browser end-to-end rendering are separate checks. Do not describe a real eight-minute MP4 render as verified until it has been run in a real supported browser and the resulting file has been inspected.
