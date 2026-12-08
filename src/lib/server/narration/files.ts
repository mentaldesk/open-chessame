import { VOICES } from '../../voices.ts';

const KOKORO = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29';
const MISAKI = 'https://raw.githubusercontent.com/hexgrad/misaki/e820629b96334db28227df37f280e4836d46fadb';

/** Which ONNX export of Kokoro is bundled. Changing it changes the voice, so recordings made with another are remade. */
export const MODEL = { file: 'onnx/model_quantized.onnx', sha256: 'c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c' };

export const ENGINE = `kokoro-82m-v1.0 ${MODEL.file}`;

const VOICE_SHA256: Record<string, string> = {
  bm_george: 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc',
  bf_emma: '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73',
  am_michael: '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1',
  af_heart: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
  af_sarah: '4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a',
};

export interface NarrationFile {
  /** Where it goes under the narration folder. */
  path: string;
  url: string;
  sha256: string;
}

/** Everything narration needs, each pinned to a revision and checked by its hash. */
export const NARRATION_FILES: NarrationFile[] = [
  { path: 'kokoro.onnx', url: `${KOKORO}/${MODEL.file}`, sha256: MODEL.sha256 },
  { path: 'tokenizer.json', url: `${KOKORO}/tokenizer.json`, sha256: '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34' },
  ...VOICES.map(({ id }) => ({ path: `voices/${id}.bin`, url: `${KOKORO}/voices/${id}.bin`, sha256: VOICE_SHA256[id] })),
  { path: 'misaki/us_gold.json', url: `${MISAKI}/misaki/data/us_gold.json`, sha256: 'dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f' },
  { path: 'misaki/us_silver.json', url: `${MISAKI}/misaki/data/us_silver.json`, sha256: 'de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475' },
  { path: 'misaki/gb_gold.json', url: `${MISAKI}/misaki/data/gb_gold.json`, sha256: '29e62f4b60261c88f7f3c2c7811ca3825978948090b72d2b27d565b729282f71' },
  { path: 'misaki/gb_silver.json', url: `${MISAKI}/misaki/data/gb_silver.json`, sha256: '48131e2d92ccc41655f4543e87e0f938e71463eb5a54be7f0693bb712ebb6bce' },
  { path: 'LICENSE', url: `${MISAKI}/LICENSE`, sha256: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4' },
];
