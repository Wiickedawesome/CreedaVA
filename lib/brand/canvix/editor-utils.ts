// Vendored from Canvix (https://github.com/mir-ashiq/canvix) — MIT License.
// Only the graphics path table is kept; everything else in the original
// editor-utils.ts (fonts catalog, palettes, snap helpers) is unused here.

export interface GraphicDef {
  id: string
  name: string
  path: string
}

export const GRAPHICS: GraphicDef[] = [
  {
    id: 'heart',
    name: 'Heart',
    path: 'M50 88 C22 66 4 48 4 28 C4 12 17 2 31 2 C40 2 47 7 50 13 C53 7 60 2 69 2 C83 2 96 12 96 28 C96 48 78 66 50 88 Z',
  },
  {
    id: 'star',
    name: 'Star',
    path: 'M50 2 L62 34 L96 35 L69 56 L78 90 L50 70 L22 90 L31 56 L4 35 L38 34 Z',
  },
  {
    id: 'burst',
    name: 'Starburst',
    path: 'M50 0 L58 14 L74 8 L76 26 L92 30 L84 44 L96 54 L82 64 L88 80 L70 78 L64 94 L50 84 L36 94 L30 78 L12 80 L18 64 L4 54 L16 44 L8 30 L24 26 L26 8 L42 14 Z',
  },
  {
    id: 'blob',
    name: 'Blob',
    path: 'M42 2 C70 -6 98 16 96 46 C94 78 68 100 40 96 C12 92 -4 66 6 40 C14 18 24 8 42 2 Z',
  },
  {
    id: 'badge',
    name: 'Badge',
    path: 'M50 2 L62 10 L77 6 L82 21 L96 27 L92 42 L99 55 L87 64 L87 79 L72 82 L64 96 L50 91 L36 96 L28 82 L13 79 L13 64 L1 55 L8 42 L4 27 L18 21 L23 6 L38 10 Z',
  },
  {
    id: 'arrow',
    name: 'Arrow',
    path: 'M8 38 L38 38 L38 12 L64 50 L38 88 L38 62 L8 62 Z',
  },
  {
    id: 'ribbon',
    name: 'Ribbon',
    path: 'M2 26 L50 2 L98 26 L98 74 L50 98 L2 74 Z M50 24 L18 42 L50 60 L82 42 Z',
  },
  {
    id: 'speech',
    name: 'Speech bubble',
    path: 'M12 2 H88 C94 2 98 6 98 12 V62 C98 68 94 72 88 72 H44 L24 96 L26 72 H12 C6 72 2 68 2 62 V12 C2 6 6 2 12 2 Z',
  },
  {
    id: 'sparkle',
    name: 'Sparkle',
    path: 'M50 0 C54 26 62 34 88 38 L96 50 L88 62 C62 66 54 74 50 100 L46 74 C38 66 26 62 12 62 L4 50 L12 38 C26 34 38 26 42 0 Z',
  },
  {
    id: 'wave',
    name: 'Wave',
    path: 'M2 60 C20 30 40 30 58 50 C72 66 86 66 98 46 L98 70 H2 Z M2 40 H98 V46 C84 58 70 56 56 40 C38 20 18 20 2 48 Z',
  },
  {
    id: 'banner',
    name: 'Banner',
    path: 'M2 10 H98 V74 L82 62 L66 74 L50 62 L34 74 L18 62 L2 74 Z',
  },
  {
    id: 'pentagon',
    name: 'Pentagon',
    path: 'M50 2 L96 36 L78 94 H22 L4 36 Z',
  },
  {
    id: 'hexagon',
    name: 'Hexagon',
    path: 'M25 4 H75 L96 50 L75 96 H25 L4 50 Z',
  },
  {
    id: 'octagon',
    name: 'Octagon',
    path: 'M30 2 H70 L96 30 V70 L70 98 H30 L4 70 V30 Z',
  },
  {
    id: 'cloud',
    name: 'Cloud',
    path: 'M24 76 C10 76 2 66 2 54 C2 42 12 33 24 34 C28 18 42 8 58 8 C76 8 90 20 92 38 C96 44 98 50 96 58 C94 70 84 76 74 76 Z',
  },
  {
    id: 'moon',
    name: 'Moon',
    path: 'M62 2 C30 8 6 34 6 62 C6 86 26 98 40 98 C20 88 12 64 22 42 C32 22 52 8 78 8 C74 4 68 2 62 2 Z',
  },
  {
    id: 'bolt',
    name: 'Bolt',
    path: 'M56 2 L18 56 H44 L38 98 L82 40 H54 Z',
  },
  {
    id: 'check-circle',
    name: 'Check circle',
    path: 'M50 2 C76 2 98 24 98 50 C98 76 76 98 50 98 C24 98 2 76 2 50 C2 24 24 2 50 2 Z M44 72 L76 40 L68 32 L44 56 L32 44 L24 52 Z',
  },
  {
    id: 'diamond',
    name: 'Diamond',
    path: 'M50 2 L98 50 L50 98 L2 50 Z',
  },
  {
    id: 'semi-circle',
    name: 'Semicircle',
    path: 'M2 50 A48 48 0 0 1 98 50 Z',
  },
  {
    id: 'frame',
    name: 'Frame',
    path: 'M2 2 H98 V98 H2 Z M14 14 V86 H86 V14 Z',
  },
]
