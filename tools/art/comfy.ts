// Minimal ComfyUI API client: check it runs, queue a workflow, wait, download outputs, upload inputs.

import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

export interface ComfyConfig {
  url: string;
  timeoutSeconds: number;
  workflow: string;
  nodes: Record<'positive' | 'negative' | 'sampler' | 'size' | 'turbo' | 'save' | 'vae' | 'decode', string>;
  character: { aspectRatio: string; megapixels: number; height: number };
  background: { aspectRatio: string; megapixels: number; width: number; height: number };
  /** Expressions: method and denoise. Blinks always redraw a band over the eyes, with faceBlinkDenoise; --touch-up uses touchDenoise. */
  expressions: { method: Method; denoise: number; faceDenoise: number; faceBlinkDenoise: number; touchDenoise?: number };
  backgroundRemoval: { model: string; resolution: number };
  /** Clean-up of the cut-out edge: shrink the mask (pixels) and soften it (blur in pixels). */
  cutout: { shrink: number; feather: number };
  maxAttempts: number;
  /** How many turbo concepts --draft makes per item. */
  draftCount: number;
}

/** How expressions are made from the base: redraw only the face, the whole image, or the same seed. */
export type Method = 'face' | 'img2img' | 'seed';

export type Workflow = Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: unknown }>;

/** An error with a message meant for the user (no stack trace needed). */
export class UserError extends Error {}

export const loadConfig = (path = 'tools/comfy/config.json'): ComfyConfig => JSON.parse(readFileSync(path, 'utf8'));

export class Comfy {
  private clientId = randomUUID();
  constructor(private config: ComfyConfig) {}

  async ensureRunning(): Promise<void> {
    try {
      const res = await fetch(`${this.config.url}/system_stats`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      throw new UserError(
        `ComfyUI is not running at ${this.config.url}.\n  Start ComfyUI (Comfy Desktop) and try again. The address is set in tools/comfy/config.json.`,
      );
    }
  }

  /** Checks that the background removal model is installed in ComfyUI. */
  async ensureBackgroundRemoval(): Promise<void> {
    const info = (await (await fetch(`${this.config.url}/object_info/LoadBackgroundRemovalModel`)).json()) as Record<string, any>;
    const options: string[] = info?.LoadBackgroundRemovalModel?.input?.required?.bg_removal_name?.[1]?.options ?? [];
    if (!options.includes(this.config.backgroundRemoval.model))
      throw new UserError(
        `ComfyUI has no background removal model "${this.config.backgroundRemoval.model}" (found: ${options.join(', ') || 'none'}).\n` +
          `  Download https://huggingface.co/ZhengPeng7/BiRefNet/resolve/main/model.safetensors (MIT license)\n` +
          `  into ComfyUI's models/background_removal/ folder as ${this.config.backgroundRemoval.model}.`,
      );
  }

  async upload(data: Buffer, name: string): Promise<string> {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(data)], { type: 'image/png' }), name);
    form.append('overwrite', 'true');
    const res = await fetch(`${this.config.url}/upload/image`, { method: 'POST', body: form });
    if (!res.ok) throw new Error(`Upload to ComfyUI failed: ${res.status} ${await res.text()}`);
    const j = (await res.json()) as { name: string; subfolder?: string };
    return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
  }

  /** Runs a workflow and returns the images of each save node, by node id. */
  async run(workflow: Workflow, saveNodes: string[]): Promise<Record<string, Buffer>> {
    const res = await fetch(`${this.config.url}/prompt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: this.clientId }),
    });
    const body = (await res.json()) as { prompt_id?: string; error?: { message?: string }; node_errors?: unknown };
    if (!res.ok || !body.prompt_id)
      throw new Error(`ComfyUI rejected the workflow: ${body.error?.message ?? res.status}\n${JSON.stringify(body.node_errors ?? {}, null, 1)}`);

    const deadline = Date.now() + this.config.timeoutSeconds * 1000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1000));
      const hist = (await (await fetch(`${this.config.url}/history/${body.prompt_id}`)).json()) as Record<string, any>;
      const entry = hist[body.prompt_id];
      if (!entry) continue;
      if (entry.status?.status_str === 'error') {
        const msg = entry.status.messages?.find((m: any[]) => m[0] === 'execution_error')?.[1];
        throw new Error(`ComfyUI failed in node ${msg?.node_id ?? '?'} (${msg?.node_type ?? '?'}): ${msg?.exception_message ?? 'unknown error'}`);
      }
      if (!entry.status?.completed) continue;
      const out: Record<string, Buffer> = {};
      for (const id of saveNodes) {
        const img = entry.outputs?.[id]?.images?.[0];
        if (!img) throw new Error(`ComfyUI finished but node ${id} saved no image.`);
        const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder ?? '', type: img.type ?? 'output' });
        out[id] = Buffer.from(await (await fetch(`${this.config.url}/view?${q}`)).arrayBuffer());
      }
      return out;
    }
    throw new Error(`ComfyUI took longer than ${this.config.timeoutSeconds}s.`);
  }
}
