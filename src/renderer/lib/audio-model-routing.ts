import { WanJuanParseModelList } from "./model-id";
import { resolveModelProtocolBindingHelper } from "./model-binding";

// TTS and transcription share the legacy audio list. Never pass that entire
// newline-separated list to one endpoint or send audio to a speech synthesizer.
export function modelsForAudioTask(value: string | string[], data: any, task: "speech" | "transcription") {
  const names = WanJuanParseModelList(value);
  const exact: string[] = [], legacy: string[] = [];
  for (const name of names) {
    const binding = resolveModelProtocolBindingHelper(data.audioModelProtocolBindings, name);
    const profile = data.modelProtocolRegistry?.[binding];
    if (profile?.category === "music") continue;
    if (profile?.requestType === "openai-audio-" + task) exact.push(name);
    else if (!["openai-audio-speech","openai-audio-transcription"].includes(profile?.requestType)) legacy.push(name);
  }
  return [...exact, ...legacy];
}
