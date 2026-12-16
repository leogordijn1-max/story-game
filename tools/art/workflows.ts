// Builds ComfyUI workflows from tools/comfy/character.json: text-to-image, image-to-image,
// with or without background removal. Node ids come from tools/comfy/config.json.

import { readFileSync } from 'node:fs';
import type { ComfyConfig, Workflow } from './comfy';

export const SAVE_IMAGE = 'out_image';
export const SAVE_MASK = 'out_mask';

export interface Job {
  positive: string;
  negative: string;
  seed: number;
  turbo: boolean;
  kind: 'character' | 'background';
  /** For image-to-image: the uploaded input image name and the denoise strength; with a mask, only that area changes. */
  init?: { image: string; denoise: number; mask?: string };
  /** Characters get their background removed (default true). */
  removeBackground?: boolean;
}

export function buildWorkflow(config: ComfyConfig, job: Job): Workflow {
  const w = JSON.parse(readFileSync(config.workflow, 'utf8')) as Workflow;
  const n = config.nodes;
  const need = (id: string) => {
    if (!w[id]) throw new Error(`Node ${id} is not in ${config.workflow}; update "nodes" in tools/comfy/config.json.`);
    return w[id].inputs;
  };
  need(n.positive).text = job.positive;
  // Keep the workflow's own quality negatives and add the style negatives.
  need(n.negative).text = [need(n.negative).text, job.negative].filter(Boolean).join(', ');
  need(n.sampler).seed = job.seed;
  need(n.turbo).value = job.turbo;
  const size = job.kind === 'character' ? config.character : config.background;
  need(n.size).aspect_ratio = size.aspectRatio;
  need(n.size).megapixels = size.megapixels;

  // Save the decoded image under our own node id, without the workflow's original save node.
  delete w[n.save];
  w[SAVE_IMAGE] = { class_type: 'SaveImage', inputs: { filename_prefix: 'story-game/img', images: [n.decode, 0] } };

  if (job.init) {
    w.init_load = { class_type: 'LoadImage', inputs: { image: job.init.image } };
    w.init_scale = {
      class_type: 'ImageScale',
      inputs: { image: ['init_load', 0], upscale_method: 'lanczos', width: ['91', 0], height: ['91', 1], crop: 'center' },
    };
    w.init_encode = { class_type: 'VAEEncode', inputs: { pixels: ['init_scale', 0], vae: [n.vae, 0] } };
    need(n.sampler).latent_image = ['init_encode', 0];
    need(n.sampler).denoise = job.init.denoise;
    if (job.init.mask) {
      w.mask_load = { class_type: 'LoadImage', inputs: { image: job.init.mask } };
      w.mask_scale = {
        class_type: 'ImageScale',
        inputs: { image: ['mask_load', 0], upscale_method: 'bilinear', width: ['91', 0], height: ['91', 1], crop: 'center' },
      };
      w.mask_to_mask = { class_type: 'ImageToMask', inputs: { image: ['mask_scale', 0], channel: 'red' } };
      w.mask_latent = { class_type: 'SetLatentNoiseMask', inputs: { samples: ['init_encode', 0], mask: ['mask_to_mask', 0] } };
      need(n.sampler).latent_image = ['mask_latent', 0];
    }
  }

  if (job.kind === 'character' && job.removeBackground !== false) {
    w.bg_model = { class_type: 'LoadBackgroundRemovalModel', inputs: { bg_removal_name: config.backgroundRemoval.model } };
    w.bg_mask = {
      class_type: 'RemoveBackground',
      inputs: { bg_removal_model: ['bg_model', 0], image: [n.decode, 0], resolution: config.backgroundRemoval.resolution },
    };
    w.bg_mask_img = { class_type: 'MaskToImage', inputs: { mask: ['bg_mask', 0] } };
    w[SAVE_MASK] = { class_type: 'SaveImage', inputs: { filename_prefix: 'story-game/mask', images: ['bg_mask_img', 0] } };
  }
  return w;
}
