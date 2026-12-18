import os
import tempfile
import threading
import gradio as gr
import spaces
import torch
from diffusers import AutoencoderKLWan, WanPipeline
from diffusers.schedulers.scheduling_unipc_multistep import UniPCMultistepScheduler
from diffusers.utils import export_to_video

MODEL_ID = "Wan-AI/Wan2.1-T2V-1.3B-Diffusers"
NEGATIVE_PROMPT = (
    "low quality, blurry, distorted anatomy, extra limbs, duplicate people, "
    "frozen motion, static image, subtitles, text, watermark, oversaturated"
)

_pipe = None
_pipe_lock = threading.Lock()


def load_pipeline():
    global _pipe
    if _pipe is not None:
        return _pipe
    with _pipe_lock:
        if _pipe is None:
            vae = AutoencoderKLWan.from_pretrained(
                MODEL_ID, subfolder="vae", torch_dtype=torch.float32
            )
            pipe = WanPipeline.from_pretrained(
                MODEL_ID, vae=vae, torch_dtype=torch.bfloat16
            )
            pipe.scheduler = UniPCMultistepScheduler.from_config(
                pipe.scheduler.config, flow_shift=3.0
            )
            pipe.enable_model_cpu_offload()
            _pipe = pipe
    return _pipe


@spaces.GPU(duration=60)
def generate_video(prompt: str, seed: int, steps: int):
    prompt = (prompt or "").strip()
    if len(prompt) < 12:
        raise gr.Error("Beschrijf de scène uitgebreider (minimaal 12 tekens).")
    steps = max(4, min(int(steps), 12))
    generator = torch.Generator(device="cuda").manual_seed(int(seed) if seed >= 0 else torch.seed())
    pipe = load_pipeline()
    try:
        result = pipe(
            prompt=prompt,
            negative_prompt=NEGATIVE_PROMPT,
            height=480,
            width=832,
            num_frames=41,
            num_inference_steps=steps,
            guidance_scale=5.0,
            generator=generator,
        )
        frames = result.frames[0]
        output_path = os.path.join(tempfile.gettempdir(), f"touchline-{os.getpid()}-{seed}.mp4")
        export_to_video(frames, output_path, fps=15)
        return output_path
    except Exception as exc:
        raise gr.Error(f"Generatie mislukt: {exc}") from exc


with gr.Blocks(title="Touchline Video Engine") as demo:
    gr.Markdown("# Touchline Video Engine\nEigen inference-code · Wan2.1 open weights · ZeroGPU")
    prompt = gr.Textbox(label="Scèneprompt", lines=4, placeholder="A cinematic football match under stadium lights...")
    with gr.Row():
        seed = gr.Number(label="Seed (-1 = random)", value=-1, precision=0)
        steps = gr.Slider(label="Inference steps (sneller = lagere kwaliteit)", minimum=4, maximum=12, step=1, value=8)
    generate = gr.Button("Genereer clip", variant="primary")
    output = gr.Video(label="Gegenereerde clip", format="mp4")
    generate.click(generate_video, inputs=[prompt, seed, steps], outputs=output, api_name="generate")

demo.queue(max_size=2)
demo.launch()
