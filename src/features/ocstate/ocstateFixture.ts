import type { OcstateDocument } from './ocstateTypes';

export const ocstateFixture = (): OcstateDocument => ({
  format: 'ocstate',
  version: 1,
  root: 'table',
  objects: {
    table: {
      slots: { deck: {}, hand: {} },
      faces: {
        default: {
          w: 100, h: 100,
          layout: {
            deck: { x: 4, y: 4, w: 30, h: 20 },
            hand: { x: 4, y: 30, w: 40, h: 20 },
          },
        },
      },
    },
    card: {
      slots: { badges: {} },
      faces: {
        front: { w: 6, h: 9, image: 'front.svg', layout: { badges: { x: 0, y: 6, w: 6, h: 3 } } },
        back: { w: 6, h: 9 },
      },
    },
  },
  entities: {
    table: { object: 'table', slots: { deck: ['alpha', 'beta'], hand: ['gamma'] } },
    alpha: { object: 'card', face: 'front', slots: { badges: ['delta'] } },
    beta: { object: 'card', face: 'back' },
    gamma: { object: 'card' },
    delta: { object: 'card' },
    loose: { object: 'card' },
  },
});
