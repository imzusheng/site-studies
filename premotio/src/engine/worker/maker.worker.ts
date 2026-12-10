import type { Rect, ViewportSize } from '../../types/story';
import type { HeroSheetPose } from '../webgl/geometryMath';
import { createPassage, type PackedPassageStep } from '../webgl/passage';
import { createCategoriesEngine, type CategoriesPiece } from '../webgl/presets';

export interface MakerWorkerRequest {
  cast: number;
  frame: ViewportSize;
  aspects: number[];
  count: number;
  still: boolean;
  wall: Rect;
  field: Rect;
  poses: HeroSheetPose[];
  slid: number;
}

export type MakerWorkerResponse =
  | {
      cast: number;
      kind: 'passage';
      steps: PackedPassageStep[];
      done: boolean;
    }
  | {
      cast: number;
      kind: 'categories';
      pieces: CategoriesPiece[];
      done: boolean;
    };

function* generateChunks(req: MakerWorkerRequest): Generator<MakerWorkerResponse, void, void> {
  const { cast, frame, aspects, count, still } = req;
  const passage = createPassage({ aspects, count, still, budget: 0 });
  passage.resize(frame);
  passage.castFrom(req.poses, req.wall, req.slid);

  let emitted = 0;
  while (passage.makeOne()) {
    if (passage.stepsMade - emitted >= 24) {
      yield {
        cast,
        kind: 'passage',
        steps: passage.packed(emitted),
        done: false,
      };
      emitted = passage.stepsMade;
    }
  }
  yield {
    cast,
    kind: 'passage',
    steps: passage.packed(emitted),
    done: true,
  };

  const categories = createCategoriesEngine({ aspects, still, budget: 0 });
  categories.resize(frame);
  categories.step(
    0,
    { over: 0, field: req.field, wall: req.wall },
    {
      cards: [],
      lens: passage.lensAt(1),
      cut: req.wall,
      box: req.wall,
      ahead: passage.ahead,
      casts: cast,
      made: true,
    },
  );
  while (categories.makeOne()) {
    const pieces = categories.pieces();
    if (pieces.length) {
      yield { cast, kind: 'categories', pieces, done: false };
    }
  }
  yield { cast, kind: 'categories', pieces: categories.pieces(), done: true };
}

function collectTransferables(obj: unknown, out: ArrayBuffer[] = []): ArrayBuffer[] {
  if (obj instanceof Float64Array) {
    if (obj.buffer instanceof ArrayBuffer) out.push(obj.buffer);
  } else if (Array.isArray(obj)) {
    for (const item of obj) collectTransferables(item, out);
  } else if (obj && typeof obj === 'object' && !(obj instanceof Map) && !(obj instanceof Set)) {
    for (const val of Object.values(obj)) collectTransferables(val, out);
  }
  return out;
}

let activeCast = -1;

self.onmessage = async (event: MessageEvent<MakerWorkerRequest>) => {
  const req = event.data;
  activeCast = req.cast;
  for (const chunk of generateChunks(req)) {
    if (activeCast !== req.cast) return;
    const transfer = collectTransferables(chunk);
    (self as unknown as Worker).postMessage(chunk, { transfer });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
};
