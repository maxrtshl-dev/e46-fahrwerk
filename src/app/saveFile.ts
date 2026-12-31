// Datei an den Betrachter geben: im Artefakt über dessen Speicherdialog, am Handy über
// „Teilen“, sonst als normaler Download.

interface Downloads {
  save: (r: { filename: string; data: Blob }) => Promise<unknown>;
}
interface ClaudeHost {
  use?: (name: string) => Promise<unknown>;
}

const host = (window as unknown as { claude?: ClaudeHost }).claude;
/** Früh anfragen: die Antwort muss da sein, wenn getippt wird. */
const downloads: Promise<Downloads | null> = host?.use ? host.use("downloads").then((d) => (d as Downloads | null) ?? null, () => null) : Promise.resolve(null);

export async function saveFile(data: Blob, filename: string): Promise<void> {
  const d = await downloads;
  if (d) {
    await d.save({ filename, data }).catch(() => undefined); // abgelehnt oder nicht möglich
    return;
  }
  const file = new File([data], filename, { type: data.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
