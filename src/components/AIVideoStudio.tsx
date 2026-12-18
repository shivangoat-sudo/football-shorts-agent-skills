import { useMemo, useRef, useState } from "react";
import type { ExportedShortResult } from "../lib/shortExporter";
import { ImagePlus, Plus, Trash2, ArrowUp, ArrowDown, Film, ShieldAlert } from "lucide-react";
import {
  type AIVideoDraft,
  type AIVideoSceneDraft,
} from "../lib/aiVideo/types";
import { validateAIVideoDraft } from "../lib/aiVideo/validation";
import { generateFreeZeroGpuVideo } from "../lib/aiVideo/freeZeroGpu";
import { installTouchlineEngine } from "../lib/aiVideo/installSpace";

const makeId = () => globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function makeScene(index: number): AIVideoSceneDraft {
  return {
    id: makeId(),
    startSec: index * 10,
    endSec: (index + 1) * 10,
    action: "",
    camera: "Cinematic medium shot",
    location: "",
    characterIds: [],
    dialogue: "",
    audioNotes: "",
  };
}

const initialDraft: AIVideoDraft = {
  prompt: "",
  durationSec: 10,
  aspectRatio: "9:16",
  language: "English",
  characters: [],
  scenes: [makeScene(0)],
};

function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function AIVideoStudio({ onGenerated }: { onGenerated: (result: ExportedShortResult) => void }) {
  const [draft, setDraft] = useState<AIVideoDraft>(initialDraft);
  const [selectedSceneId, setSelectedSceneId] = useState(initialDraft.scenes[0].id);
  const [hfToken, setHfToken] = useState("");
  const [spaceId, setSpaceId] = useState(() => {
    try { return window.localStorage.getItem("touchline.videoEngine.spaceId") ?? ""; }
    catch { return ""; }
  });
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [generationMessage, setGenerationMessage] = useState("");
  const [generationProgress, setGenerationProgress] = useState(0);
  const [installing, setInstalling] = useState(false);
  const [installMessage, setInstallMessage] = useState("");
  const abortControllerRef = useRef<AbortController | null>(null);

  const issues = useMemo(() => validateAIVideoDraft(draft), [draft]);
  const selectedScene = draft.scenes.find((scene) => scene.id === selectedSceneId) ?? draft.scenes[0];

  function updateScene(id: string, patch: Partial<AIVideoSceneDraft>) {
    setDraft((current) => ({
      ...current,
      scenes: current.scenes.map((scene) => scene.id === id ? { ...scene, ...patch } : scene),
    }));
  }

  function updateDuration(value: number) {
    const durationSec = Math.max(10, Math.min(30, Math.round(value / 10) * 10));
    const sceneCount = durationSec / 10;
    setDraft((current) => {
      const scenes = [...current.scenes];
      while (scenes.length < sceneCount) scenes.push(makeScene(scenes.length));
      const nextScenes = scenes.slice(0, sceneCount).map((scene, index) => ({
        ...scene,
        startSec: index * 10,
        endSec: (index + 1) * 10,
      }));
      return { ...current, durationSec, scenes: nextScenes };
    });
    setSelectedSceneId((current) => {
      const index = draft.scenes.findIndex((scene) => scene.id === current);
      return index >= 0 && index < sceneCount ? current : draft.scenes[sceneCount - 1]?.id ?? draft.scenes[0].id;
    });
  }

  function addScene() {
    if (draft.scenes.length >= 3) return;
    const next = makeScene(draft.scenes.length);
    setDraft((current) => ({
      ...current,
      durationSec: current.scenes.length * 10 + 10,
      scenes: [...current.scenes, next],
    }));
    setSelectedSceneId(next.id);
    setGenerationError("");
  }

  function removeScene(id: string) {
    if (draft.scenes.length <= 1) return;
    const next = draft.scenes.filter((scene) => scene.id !== id).map((scene, index) => ({
      ...scene,
      startSec: index * 10,
      endSec: (index + 1) * 10,
    }));
    setDraft((current) => ({ ...current, durationSec: next.length * 10, scenes: next }));
    if (selectedSceneId === id) setSelectedSceneId(next[Math.max(0, draft.scenes.findIndex((scene) => scene.id === id) - 1)].id);
  }

  function moveScene(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= draft.scenes.length) return;
    setDraft((current) => {
      const scenes = [...current.scenes];
      [scenes[index], scenes[target]] = [scenes[target], scenes[index]];
      return {
        ...current,
        scenes: scenes.map((scene, slot) => ({ ...scene, startSec: slot * 10, endSec: (slot + 1) * 10 })),
      };
    });
  }

  async function handleInstallEngine() {
    if (installing || generating) return;
    if (!hfToken.trim()) { setGenerationError("Vul eerst een Hugging Face-token met schrijfrechten in."); return; }
    setInstalling(true);
    setGenerationError("");
    setInstallMessage("Jouw eigen ZeroGPU-Space wordt aangemaakt en de Touchline-engine wordt geüpload...");
    try {
      const installed = await installTouchlineEngine(hfToken);
      setSpaceId(installed.spaceId);
      try { window.localStorage.setItem("touchline.videoEngine.spaceId", installed.spaceId); } catch { /* storage may be disabled */ }
      setInstallMessage(`Installatiebestanden geplaatst in ${installed.spaceId}. Hugging Face moet de Space nu bouwen en de modelgewichten laden; dit kan meerdere minuten duren.`);
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : "Installatie van de eigen Video Engine is mislukt.");
      setInstallMessage("");
    } finally { setInstalling(false); }
  }

  async function handleGenerate() {
    if (generating) return;
    if (issues.length > 0) {
      setGenerationError("Los eerst de projectcontrolepunten op voordat je genereert.");
      return;
    }
    if (!draft.prompt.trim() || draft.scenes.some((scene) => !scene.action.trim())) {
      setGenerationError("Vul de hoofdprompt en de beschrijving van iedere scène in.");
      return;
    }
    if (!spaceId.trim() || !hfToken.trim()) {
      setGenerationError("Vul eerst de Space-ID van jouw eigen Touchline Video Engine en je Hugging Face-token (schrijfrechten voor installatie) in.");
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setGenerating(true);
    setGenerationError("");
    setGenerationProgress(1);
    setGenerationMessage("Videomotor starten...");

    try {
      const scenes = draft.scenes.map((scene, index) => {
        const characterNotes = draft.characters
          .filter((character) => scene.characterIds.includes(character.id))
          .map((character) => `${character.name}: ${character.appearanceNotes}. Continuity: ${character.continuityNotes}`);
        const parts = [
          draft.prompt.trim(),
          `Scene ${index + 1}: ${scene.action.trim()}`,
          scene.camera ? `Camera: ${scene.camera}` : "",
          scene.location ? `Location: ${scene.location}` : "",
          characterNotes.join(". "),
          `Visual language: ${draft.language}`,
          "Cinematic, natural motion, coherent composition, no captions or on-screen text.",
        ];
        return { prompt: parts.filter(Boolean).join(". ") };
      });

      const result = await generateFreeZeroGpuVideo({
        scenes,
        aspectRatio: draft.aspectRatio === "9:16" ? "9:16" : "16:9",
        spaceId: spaceId.trim(),
        token: hfToken.trim(),
        signal: controller.signal,
        onProgress: (progress) => {
          setGenerationProgress(Math.round(progress.percent));
          setGenerationMessage(progress.message);
        },
      });

      const url = URL.createObjectURL(result.blob);
      onGenerated({
        url,
        blob: result.blob,
        filename: result.filename,
        mimeType: "video/mp4",
        durationSec: result.durationSec,
        suggestedTitle: draft.prompt.trim().slice(0, 100),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "De videoproductie is mislukt.";
      setGenerationError(message);
      setGenerationMessage("");
    } finally {
      abortControllerRef.current = null;
      setGenerating(false);
    }
  }

  function cancelGeneration() {
    abortControllerRef.current?.abort();
  }

  return (
    <section className="ai-studio" aria-labelledby="ai-studio-title">
      <header className="ai-studio-header">
        <div>
          <div className="ai-studio-kicker">TOUCHLINE / GENERATIVE VIDEO</div>
          <h1 id="ai-studio-title">AI Video Studio</h1>
          <p>Ontwerp, genereer en exporteer in Touchline. De AI draait op jouw eigen Touchline Video Engine.</p>
        </div>
        <span className="ai-studio-status">Eigen Wan 2.1-engine · experimenteel</span>
      </header>

      <div className="ai-studio-grid">
        <div className="ai-studio-main">
          <section className="ai-panel">
            <div className="ai-panel-title"><Film size={17} /> Projectinstellingen</div>
            <label className="ai-field">Hoofdprompt
              <textarea value={draft.prompt} onChange={(event) => setDraft((current) => ({ ...current, prompt: event.target.value }))} placeholder="Beschrijf het verhaal, de visuele stijl, sfeer en het onderwerp..." rows={4} />
            </label>
            <div className="ai-settings-grid">
              <label className="ai-field">Videolengte
                <select value={draft.durationSec} onChange={(event) => updateDuration(Number(event.target.value))}>
                  <option value={10}>10 seconden · 1 scène</option>
                  <option value={20}>20 seconden · 2 scènes</option>
                  <option value={30}>30 seconden · 3 scènes</option>
                </select>
              </label>
              <label className="ai-field">Beeldverhouding
                <select value={draft.aspectRatio} onChange={(event) => setDraft((current) => ({ ...current, aspectRatio: event.target.value as AIVideoDraft["aspectRatio"] }))}>
                  <option value="9:16">9:16 · Shorts</option>
                  <option value="16:9">16:9 · YouTube</option>
                </select>
              </label>
              <label className="ai-field">Prompttaal
                <select value={draft.language} onChange={(event) => setDraft((current) => ({ ...current, language: event.target.value }))}>
                  <option>English</option><option>Nederlands</option><option>Español</option><option>Deutsch</option><option>Français</option>
                </select>
              </label>
            </div>
          </section>

          <section className="ai-panel">
            <div className="ai-panel-title"><ImagePlus size={17} /> Personages & referentiebeelden</div>
            <p>De gratis Self-Forcing-videomotor werkt met tekstprompts. Uiterlijkbeschrijvingen kunnen in scènes worden verwerkt, maar uploadbare referentiebeelden en gegarandeerde karakterconsistentie worden niet ondersteund.</p>
          </section>

          <section className="ai-panel">
            <div className="ai-panel-heading">
              <div><div className="ai-panel-title">Scènes & tijdlijn</div><p>{draft.scenes.length} clips · circa {formatTime(draft.durationSec)} totale video</p></div>
              <button type="button" className="ai-button ai-button-secondary" onClick={addScene} disabled={draft.scenes.length >= 3 || generating}><Plus size={15} /> Scène toevoegen</button>
            </div>
            <div className="ai-timeline">
              {draft.scenes.map((scene, index) => (
                <button type="button" key={scene.id} className={`ai-timeline-scene ${selectedSceneId === scene.id ? "is-selected" : ""}`} style={{ flexGrow: 1 }} onClick={() => setSelectedSceneId(scene.id)}>
                  <strong>SCÈNE {index + 1}</strong><span>{formatTime(scene.startSec)} – {formatTime(scene.endSec)}</span>
                </button>
              ))}
            </div>
            {selectedScene && <div className="ai-scene-editor">
              <div className="ai-scene-top"><strong>Scène {draft.scenes.findIndex((scene) => scene.id === selectedScene.id) + 1}</strong><div className="ai-scene-actions">
                <button type="button" className="ai-icon-button" aria-label="Scène omhoog" onClick={() => moveScene(draft.scenes.findIndex((scene) => scene.id === selectedScene.id), -1)} disabled={generating}><ArrowUp size={15} /></button>
                <button type="button" className="ai-icon-button" aria-label="Scène omlaag" onClick={() => moveScene(draft.scenes.findIndex((scene) => scene.id === selectedScene.id), 1)} disabled={generating}><ArrowDown size={15} /></button>
                <button type="button" className="ai-icon-button" aria-label="Scène verwijderen" onClick={() => removeScene(selectedScene.id)} disabled={draft.scenes.length <= 1 || generating}><Trash2 size={15} /></button>
              </div></div>
              <p>Elke scène wordt als een afzonderlijke clip van ongeveer 10 seconden gegenereerd.</p>
              <label className="ai-field">Actie / scènebeschrijving<textarea rows={3} value={selectedScene.action} onChange={(event) => updateScene(selectedScene.id, { action: event.target.value })} placeholder="Wat gebeurt er precies in beeld?" disabled={generating || installing} /></label>
              <div className="ai-settings-grid">
                <label className="ai-field">Camera<input value={selectedScene.camera} onChange={(event) => updateScene(selectedScene.id, { camera: event.target.value })} placeholder="Close-up, tracking shot..." disabled={generating || installing} /></label>
                <label className="ai-field">Locatie<input value={selectedScene.location} onChange={(event) => updateScene(selectedScene.id, { location: event.target.value })} placeholder="Waar speelt de scène zich af?" disabled={generating} /></label>
              </div>
              <label className="ai-field">Dialoog (wordt niet als audio gegenereerd)<input value={selectedScene.dialogue} onChange={(event) => updateScene(selectedScene.id, { dialogue: event.target.value })} placeholder="Gesproken tekst (alleen als productienotitie)" disabled={generating} /></label>
              <label className="ai-field">Audio / geluid (wordt niet gegenereerd)<input value={selectedScene.audioNotes} onChange={(event) => updateScene(selectedScene.id, { audioNotes: event.target.value })} placeholder="Muziek of geluid als productienotitie" disabled={generating} /></label>
            </div>}
          </section>
        </div>

        <aside className="ai-studio-side">
          <section className="ai-panel ai-validation-panel">
            <div className="ai-panel-title"><ShieldAlert size={17} /> Projectcontrole</div>
            <div className={issues.length ? "ai-validation-count has-issues" : "ai-validation-count"}>{issues.length ? `${issues.length} aandachtspunten` : "Concept is geldig"}</div>
            {issues.length ? <ul>{issues.map((issue, index) => <li key={`${issue.path}-${index}`}>{issue.message}</li>)}</ul> : <p>De prompt en scène-indeling voldoen aan de basiscontroles.</p>}
          </section>
          <section className="ai-panel">
            <div className="ai-panel-title">Jouw eigen Video Engine</div>
            <label className="ai-field">Eigen Space-ID
              <input autoComplete="off" spellCheck={false} value={spaceId} onChange={(event) => { setSpaceId(event.target.value); try { window.localStorage.setItem("touchline.videoEngine.spaceId", event.target.value); } catch { /* storage may be disabled */ } }} placeholder="jouw-gebruikersnaam/touchline-video-engine" disabled={generating || installing} />
            </label>
            <label className="ai-field">Hugging Face read-token
              <input type="password" autoComplete="off" spellCheck={false} value={hfToken} onChange={(event) => setHfToken(event.target.value)} placeholder="hf_..." disabled={generating || installing} />
            </label>
            <p>Gebruik de knop hieronder om jouw eigen publieke ZeroGPU-Space automatisch aan te maken en onze modelcode te uploaden. Daarvoor is een Hugging Face-token met schrijfrechten nodig. De token blijft alleen in het geheugen van deze pagina en wordt niet opgeslagen door Touchline. Daarna kun je alle video’s vanuit deze interface maken. Let op: Hugging Face laat geschikte gratis persoonlijke accounts (geverifieerd e-mailadres en account ouder dan 30 dagen) maximaal twee eigen ZeroGPU-Spaces hosten. Als jouw account niet aan die voorwaarden voldoet, is een ZeroGPU-communitygrant nodig; een CPU-Space is niet snel genoeg voor deze engine. De gratis GPU-quota en wachtrijen blijven beperkt.</p>
            <p>Maak een token via <a href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">Hugging Face tokeninstellingen</a>. Kies schrijfrechten voor de eenmalige installatie. Je hoeft daarna niet meer naar een ander tabblad om video’s te genereren.</p>
            <button type="button" className="ai-button ai-button-secondary" onClick={() => void handleInstallEngine()} disabled={installing || generating || !hfToken.trim()}>{installing ? "Engine installeren..." : spaceId ? "Engine opnieuw installeren / bijwerken" : "Maak mijn eigen Video Engine aan"}</button>\n            {installMessage && <p role="status">{installMessage}</p>}
            <button type="button" className="ai-button ai-button-primary" onClick={() => void handleGenerate()} disabled={generating || installing || !spaceId.trim() || !hfToken.trim() || issues.length > 0 || !draft.prompt.trim() || draft.scenes.some((scene) => !scene.action.trim())}>
              {generating ? "Video wordt gegenereerd..." : "Genereer MP4 in Touchline"}
            </button>
            {generating && <>
              <div className="ai-validation-count">{generationProgress}%</div>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={generationProgress} style={{ height: 8, borderRadius: 8, background: "rgba(127,127,127,.2)", overflow: "hidden" }}>
                <div style={{ width: `${generationProgress}%`, height: "100%", background: "currentColor", transition: "width .3s ease" }} />
              </div>
              <p role="status" aria-live="polite">{generationMessage}</p>
              <button type="button" className="ai-button ai-button-secondary" onClick={cancelGeneration}>Annuleren</button>
            </>}
            {generationError && <p className="ai-generation-error" role="alert">{generationError}</p>}
            <p className="ai-small-note">De eerste engine maakt stille clips van ongeveer 2,7 seconden per scène met Wan 2.1 (1.3B). Drie scènes leveren dus circa 8,2 seconden video op; dit is nog een technische eerste versie, niet de uiteindelijke Shorts-lengte. Referentiebeelden, vaste personage-identiteit, spraak en muziek ontbreken. De browser gebruikt FFmpeg om de ontvangen clips tot één MP4 samen te voegen. De uiteindelijke MP4 gaat automatisch naar de bestaande YouTube-publicatiestap; uploaden vereist je expliciete bevestiging.</p>
          </section>
        </aside>
      </div>
    </section>
  );
}
