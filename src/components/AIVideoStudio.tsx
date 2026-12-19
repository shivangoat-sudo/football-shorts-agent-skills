import { useMemo, useRef, useState } from "react";
import type { ExportedShortResult } from "../lib/shortExporter";
import { Film, ShieldAlert, Clapperboard, Download, XCircle } from "lucide-react";
import { createLongVideoPlan, formatVideoTime, LONG_VIDEO_MAX_SECONDS } from "../lib/aiVideo/longFormEngine";
import { renderLongFormVideo } from "../lib/aiVideo/longFormRenderer";

const PRESETS = [
  { label: "00:30", value: 30 }, { label: "01:00", value: 60 },
  { label: "02:00", value: 120 }, { label: "03:00", value: 180 },
  { label: "04:00", value: 240 }, { label: "05:00", value: 300 },
  { label: "06:00", value: 360 }, { label: "07:00", value: 420 },
  { label: "08:00", value: 480 },
];

export default function AIVideoStudio({ onGenerated }: { onGenerated: (result: ExportedShortResult) => void }) {
  const [prompt, setPrompt] = useState("");
  const [durationSec, setDurationSec] = useState(60);
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "16:9">("16:9");
  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [lastResult, setLastResult] = useState<ExportedShortResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const plan = useMemo(() => {
    if (prompt.trim().length < 20) return null;
    try { return createLongVideoPlan(prompt, durationSec, aspectRatio); }
    catch { return null; }
  }, [prompt, durationSec, aspectRatio]);

  async function handleRender() {
    if (rendering) return;
    if (prompt.trim().length < 20) {
      setError("Beschrijf het onderwerp en de belangrijkste gebeurtenissen in minimaal 20 tekens.");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setRendering(true);
    setError("");
    setLastResult(null);
    setProgress(0);
    setStatus("Render voorbereiden...");
    try {
      const result = await renderLongFormVideo({
        prompt,
        durationSec,
        aspectRatio,
        signal: controller.signal,
        onProgress: (next) => {
          setProgress(next.percent);
          setStatus(next.message);
        },
      });
      const url = URL.createObjectURL(result.blob);
      const exported: ExportedShortResult = {
        url,
        blob: result.blob,
        filename: result.filename,
        mimeType: "video/mp4",
        durationSec: result.durationSec,
        suggestedTitle: prompt.trim().slice(0, 100),
      };
      setLastResult(exported);
      onGenerated(exported);
      setStatus("MP4 succesvol gerenderd en aan de bestaande exportworkflow doorgegeven.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "De videorender is mislukt.";
      setError(message);
      setStatus("");
    } finally {
      abortRef.current = null;
      setRendering(false);
    }
  }

  function cancelRender() {
    abortRef.current?.abort();
  }

  return (
    <section className="ai-studio" aria-labelledby="ai-studio-title">
      <header className="ai-studio-header">
        <div>
          <div className="ai-studio-kicker">TOUCHLINE / CODE VIDEO ENGINE</div>
          <h1 id="ai-studio-title">Touchline Video Studio</h1>
          <p>Maak een doorlopende voetbalvideo vanuit één vaste visuele wereld — tot acht minuten.</p>
        </div>
        <span className="ai-studio-status">Eigen render-engine · geen externe videogenerator</span>
      </header>

      <div className="ai-studio-grid">
        <div className="ai-studio-main">
          <section className="ai-panel">
            <div className="ai-panel-title"><Film size={17} /> Projectinstellingen</div>
            <label className="ai-field">Verhaal / productiebrief
              <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Beschrijf de voetbalvideo: onderwerp, wedstrijdsituatie, sfeer, gebeurtenissen en gewenste opbouw..." rows={6} disabled={rendering} />
            </label>
            <div className="ai-settings-grid">
              <label className="ai-field">Videolengte
                <select value={durationSec} onChange={(event) => setDurationSec(Number(event.target.value))} disabled={rendering}>
                  {PRESETS.map((preset) => <option key={preset.value} value={preset.value}>{preset.label}{preset.value === 480 ? " · maximum" : ""}</option>)}
                </select>
              </label>
              <label className="ai-field">Beeldverhouding
                <select value={aspectRatio} onChange={(event) => setAspectRatio(event.target.value as "9:16" | "16:9")} disabled={rendering}>
                  <option value="16:9">16:9 · YouTube</option>
                  <option value="9:16">9:16 · Shorts</option>
                </select>
              </label>
              <div className="ai-field"><span>Renderprofiel</span><div className="ai-render-profile">18 fps · 480p · H.264 MP4</div></div>
            </div>
          </section>

          <section className="ai-panel">
            <div className="ai-panel-title"><Clapperboard size={17} /> Continuïteitsplan</div>
            <div className="ai-continuity-grid">
              <div><strong>Camera</strong><span>Vaste wide-angle</span></div>
              <div><strong>Omgeving</strong><span>Eén stadion</span></div>
              <div><strong>Montage</strong><span>Doorlopende opname</span></div>
              <div><strong>Wisselingen</strong><span>Alleen zachte beat-overgangen</span></div>
            </div>
            <p>De renderer gebruikt één vaste camerahoek en dezelfde stadionopbouw gedurende de volledige video. Er zijn geen willekeurige cameracuts om de paar seconden. Alleen de wedstrijdanimatie en verhaalfase veranderen geleidelijk.</p>
          </section>

          <section className="ai-panel">
            <div className="ai-panel-heading">
              <div><div className="ai-panel-title">Automatische tijdlijn</div><p>{plan ? `${plan.beats.length} verhaalsegmenten · ${formatVideoTime(durationSec)} totaal` : "Vul eerst je productiebrief in."}</p></div>
              <span className="ai-timeline-total">{formatVideoTime(durationSec)}</span>
            </div>
            {plan ? <div className="ai-long-timeline">
              {plan.beats.map((beat) => (
                <div className="ai-long-beat" key={beat.id}>
                  <span>{formatVideoTime(beat.startSec)}–{formatVideoTime(beat.endSec)}</span>
                  <strong>{beat.title}</strong>
                  <small>{beat.description}</small>
                </div>
              ))}
            </div> : <div className="ai-empty">Je tijdlijn wordt automatisch opgebouwd in blokken van maximaal 30 seconden.</div>}
          </section>
        </div>

        <aside className="ai-studio-side">
          <section className="ai-panel ai-validation-panel">
            <div className="ai-panel-title"><ShieldAlert size={17} /> Productiecontrole</div>
            <div className={prompt.trim().length >= 20 ? "ai-validation-count" : "ai-validation-count has-issues"}>{prompt.trim().length >= 20 ? "Klaar om te renderen" : "Productiebrief ontbreekt"}</div>
            <ul>
              <li>Maximale lengte: {formatVideoTime(LONG_VIDEO_MAX_SECONDS)}.</li>
              <li>Vaste cameravoering en vaste stadionomgeving.</li>
              <li>Automatische tijdlijn met aansluitende segmenten.</li>
              <li>MP4-export via FFmpeg in de browser.</li>
            </ul>
          </section>

          <section className="ai-panel">
            <div className="ai-panel-title">Render jouw video</div>
            <p>De video wordt rechtstreeks uit code opgebouwd. Je laptop voert geen AI-inferentie uit, maar rendert wel de animatie en zet de opname om naar MP4. Houd deze pagina tijdens de render open en actief; een video van acht minuten duurt minimaal ongeveer acht minuten om op te nemen.</p>
            <button type="button" className="ai-button ai-button-primary" onClick={() => void handleRender()} disabled={rendering || prompt.trim().length < 20}>
              {rendering ? "Video wordt gerenderd..." : "Render volledige MP4"}
            </button>
            {rendering && <>
              <div className="ai-validation-count">{progress}%</div>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} style={{ height: 8, borderRadius: 8, background: "rgba(127,127,127,.2)", overflow: "hidden" }}>
                <div style={{ width: `${progress}%`, height: "100%", background: "currentColor", transition: "width .3s ease" }} />
              </div>
              <p role="status" aria-live="polite">{status}</p>
              <button type="button" className="ai-button ai-button-secondary" onClick={cancelRender}><XCircle size={15} /> Render annuleren</button>
            </>}
            {status && !rendering && <p role="status">{status}</p>}
            {error && <p className="ai-generation-error" role="alert">{error}</p>}
            {lastResult && <div className="ai-render-result">
              <video src={lastResult.url} controls playsInline />
              <a className="ai-button ai-button-secondary" href={lastResult.url} download={lastResult.filename}><Download size={15} /> Download MP4</a>
            </div>}
            <p className="ai-small-note">Belangrijk: dit is een code-gerenderde, gestileerde voetbalanimatie — geen fotorealistische AI-video. De renderer gebruikt geen externe video-AI-dienst of betaalde GPU. De huidige versie exporteert zonder gegenereerde spraak of muziek. De bestaande YouTube-publicatiestap blijft afzonderlijk en vereist jouw bevestiging.</p>
          </section>
        </aside>
      </div>
    </section>
  );
}
