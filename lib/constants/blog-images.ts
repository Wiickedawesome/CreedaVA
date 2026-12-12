/**
 * Curated Unsplash photos used as the blog-thumbnail fallback.
 *
 * The admin editor asks the Unsplash API for a unique cover first (see
 * `lib/server/unsplash.ts`); this list is what `pickFeaturedImage()` scores
 * against when the key is missing or the API is unreachable. Because the list
 * is small, two posts on the same topic can land on the same photo — which is
 * why it is a fallback rather than the primary source.
 *
 * All URLs must point at `images.unsplash.com`, which is allow-listed in
 * `next.config.mjs` under `images.remotePatterns`.
 */

export interface ThumbnailPhoto {
  /** Unsplash photo id, e.g. "photo-1521737711867-e3b97375f902" */
  id: string;
  /** Short human description used in AI prompt instructions */
  label: string;
  /**
   * Photographer, as Unsplash publishes it.
   *
   * Unsplash's terms require attribution wherever a photo is displayed, and the
   * blog renders a credit line under the cover. Storing it beside the id means a
   * curated photo can be attributed without a second API call.
   */
  credit: string;
  /** Lowercase tokens used for keyword scoring */
  keywords: string[];
}

export const THUMBNAIL_PHOTOS: ThumbnailPhoto[] = [
  {
    id: "photo-1499914485622-a88fac536970",
    label: "woman working at a laptop in a bright office",
    credit: "Christin Hume",
    keywords: ["laptop","work","remote"],
  },
  {
    id: "photo-1515378791036-0648a3ef77b2",
    label: "hands typing on a laptop keyboard",
    credit: "Christin Hume",
    keywords: ["laptop","work","remote","typing","keyboard"],
  },
  {
    id: "photo-1508780709619-79562169bc64",
    label: "woman in a white shirt smiling at a laptop",
    credit: "Kaitlyn Baker",
    keywords: ["laptop","work","remote"],
  },
  {
    id: "photo-1602016736566-7ed6a58894bd",
    label: "two people talking across a desk",
    credit: "Luke Southern",
    keywords: ["desk","workspace","office"],
  },
  {
    id: "photo-1698743280921-bcfb3bffc21f",
    label: "woman writing in a notebook at a desk",
    credit: "Sable Flow",
    keywords: ["notes","planning","writing","desk","workspace","office"],
  },
  {
    id: "photo-1657615291686-faf7df10b1c8",
    label: "man working at a laptop by a window",
    credit: "onehundredseventyfive",
    keywords: ["laptop","work","remote","thinking","focus","quiet"],
  },
  {
    id: "photo-1758598497414-3ddd779e2611",
    label: "hands resting on a laptop keyboard",
    credit: "Vitaly Gariev",
    keywords: ["laptop","work","remote"],
  },
  {
    id: "photo-1570215171424-f74325192b55",
    label: "woman wearing a headset at a computer",
    credit: "Zan Lazarevic",
    keywords: ["support","customer","call"],
  },
  {
    id: "photo-1499750310107-5fef28a66643",
    label: "laptop and notebook on a desk with a plant",
    credit: "Andrew Neel",
    keywords: ["laptop","work","remote","notes","planning","writing","desk","workspace","office","calm"],
  },
  {
    id: "photo-1487017159836-4e23ece2e4cf",
    label: "minimal desk with an open laptop",
    credit: "Luca Bravo",
    keywords: ["laptop","work","remote","desk","workspace","office"],
  },
  {
    id: "photo-1505330622279-bf7d7fc918f4",
    label: "bright desk with a laptop, plant and notebook",
    credit: "Arnel Hasanovic",
    keywords: ["laptop","work","remote","notes","planning","writing","desk","workspace","office","calm"],
  },
  {
    id: "photo-1558478551-1a378f63328e",
    label: "desk with an open laptop on wood",
    credit: "Alexa Williams",
    keywords: ["laptop","work","remote","desk","workspace","office"],
  },
  {
    id: "photo-1571624436279-b272aff752b5",
    label: "desk with an open laptop, papers and a pen",
    credit: "S O C I A L . C U T",
    keywords: ["laptop","work","remote","desk","workspace","office"],
  },
  {
    id: "photo-1582653291997-079a1c04e5a1",
    label: "desk with a large monitor and a laptop",
    credit: "Danielle Cerullo",
    keywords: ["laptop","work","remote","desk","workspace","office"],
  },
  {
    id: "photo-1600427652630-f97cc4db10cd",
    label: "laptop, notebook and small plant on a white desk",
    credit: "TienDat Nguyen",
    keywords: ["laptop","work","remote","notes","planning","writing","desk","workspace","office","calm"],
  },
  {
    id: "photo-1777264935754-aa53096c2d68",
    label: "people seated around a meeting table",
    credit: "Aakriti Raina",
    keywords: ["meeting","team","collaboration"],
  },
  {
    id: "photo-1553775282-20af80779df7",
    label: "group of colleagues talking in an office",
    credit: "Petr Macháček",
    keywords: ["office","work","business"],
  },
  {
    id: "photo-1766066014237-00645c74e9c6",
    label: "team meeting around a table with laptops",
    credit: "BaljkanN4 📸",
    keywords: ["laptop","work","remote","meeting","team","collaboration","group"],
  },
  {
    id: "photo-1626863905121-3b0c0ed7b94c",
    label: "two people in conversation at a table",
    credit: "Charanjeet Dhiman",
    keywords: ["office","work","business"],
  },
  {
    id: "photo-1603714228681-b399854b8f80",
    label: "people in discussion around a table",
    credit: "LumenSoft Technologies",
    keywords: ["office","work","business"],
  },
  {
    id: "photo-1550592704-6c76defa9985",
    label: "woman with a headset taking a call",
    credit: "lilartsy",
    keywords: ["support","customer","call"],
  },
  {
    id: "photo-1488190211105-8b0e65b80b4e",
    label: "woman with a headset looking at a screen",
    credit: "Thought Catalog",
    keywords: ["support","customer","call"],
  },
  {
    id: "photo-1600188769045-bc6026bfc8cd",
    label: "person with a headset at a desk",
    credit: "Darius Bashar",
    keywords: ["support","customer","call","desk","workspace","office"],
  },
  {
    id: "photo-1456324504439-367cee3b3c32",
    label: "headset beside a computer keyboard",
    credit: "Cathryn Lavery",
    keywords: ["support","customer","call"],
  },
  {
    id: "photo-1497032628192-86f99bcd76bc",
    label: "woman with a headset in front of a monitor",
    credit: "ian dooley",
    keywords: ["support","customer","call"],
  },
  {
    id: "photo-1500989145603-8e7ef71d639e",
    label: "person writing notes in a notebook",
    credit: "Lukas Blazek",
    keywords: ["notes","planning","writing"],
  },
  {
    id: "photo-1599008633840-052c7f756385",
    label: "hands writing in an open notebook",
    credit: "Kelly Sikkema",
    keywords: ["notes","planning","writing"],
  },
  {
    id: "photo-1612831455359-970e23a1e4e9",
    label: "open notebook with a handwritten page",
    credit: "Surface",
    keywords: ["notes","planning","writing"],
  },
  {
    id: "photo-1588196749597-9ff075ee6b5b",
    label: "person writing at a desk with a laptop",
    credit: "Chris Montgomery",
    keywords: ["laptop","work","remote","desk","workspace","office"],
  },
  {
    id: "photo-1616587226960-4a03badbe8bf",
    label: "person writing notes beside a laptop",
    credit: "LinkedIn Sales Solutions",
    keywords: ["laptop","work","remote"],
  },
  {
    id: "photo-1588873281272-14886ba1f737",
    label: "coffee cup beside an open notebook",
    credit: "Dylan Ferreira",
    keywords: ["notes","planning","writing","coffee","break","desk"],
  },
  {
    id: "photo-1556565681-306458ef93cd",
    label: "white coffee cup on a wooden table",
    credit: "CoWomen",
    keywords: ["coffee","break","desk"],
  },
  {
    id: "photo-1794415286919-b9178fea600f",
    label: "mug of coffee beside a laptop and notebook",
    credit: "David Marquez",
    keywords: ["laptop","work","remote","notes","planning","writing","coffee","break","desk"],
  },
  {
    id: "photo-1657819307873-c57e45f65f6d",
    label: "coffee cup next to a notebook and pen",
    credit: "2H Media",
    keywords: ["notes","planning","writing","coffee","break","desk"],
  },
  {
    id: "photo-1758520144479-75c78128635c",
    label: "white cup of coffee beside a notebook",
    credit: "Vitaly Gariev",
    keywords: ["notes","planning","writing","coffee","break","desk"],
  },
  {
    id: "photo-1556505619-560ec2cb7c94",
    label: "laptop showing a video call",
    credit: "Luis Villafranca",
    keywords: ["laptop","work","remote","video","call"],
  },
  {
    id: "photo-1556505619-58f906d76346",
    label: "person at a desk on a video call",
    credit: "Luis Villafranca",
    keywords: ["desk","workspace","office","video","call","remote"],
  },
  {
    id: "photo-1762341103888-8ccf22b482d4",
    label: "laptop on a desk showing a video conference",
    credit: "Zulfugar Karimov",
    keywords: ["laptop","work","remote","desk","workspace","office","video","call"],
  },
  {
    id: "photo-1681418659069-eef28d44aeab",
    label: "woman sitting at a desk on a video call",
    credit: "EFFYDESK",
    keywords: ["desk","workspace","office","video","call","remote"],
  },
  {
    id: "photo-1629317337307-e37f95ebc372",
    label: "laptop screen showing a video call grid",
    credit: "Workperch",
    keywords: ["laptop","work","remote","video","call"],
  },
  {
    id: "photo-1669490893500-97456444f578",
    label: "team working around a table in an office",
    credit: "Hans",
    keywords: ["team","collaboration","group"],
  },
  {
    id: "photo-1435527173128-983b87201f4d",
    label: "people seated around a table in a meeting",
    credit: "Eric Rothermel",
    keywords: ["meeting","team","collaboration"],
  },
  {
    id: "photo-1611988615248-5d4f0b9ac31e",
    label: "colleagues collaborating around a table",
    credit: "Kyrie kim",
    keywords: ["office","work","business"],
  },
  {
    id: "photo-1506784365847-bbad939e9335",
    label: "two people working together at a laptop",
    credit: "Estée Janssens",
    keywords: ["laptop","work","remote"],
  },
  {
    id: "photo-1611302457661-d24c21494f2a",
    label: "colleagues working together at a table with laptops",
    credit: "Blessing Ri",
    keywords: ["laptop","work","remote"],
  },
  {
    id: "photo-1762923756718-264874c14249",
    label: "laptop on a table in a coffee shop",
    credit: "Steph Quernemoen",
    keywords: ["laptop","work","remote","coffee","break","desk"],
  },
  {
    id: "photo-1662394028800-72d251e4bdbb",
    label: "person working on a laptop in a cafe",
    credit: "Taylor Flowe",
    keywords: ["laptop","work","remote"],
  },
  {
    id: "photo-1534432295314-d934309ea09d",
    label: "laptop and coffee on a wooden table",
    credit: "Kirsten Drew",
    keywords: ["laptop","work","remote","coffee","break","desk"],
  },
  {
    id: "photo-1704770064557-416292d1f4bd",
    label: "colleagues talking in an office",
    credit: "Paul Esch-Laurent",
    keywords: ["office","work","business"],
  },
  {
    id: "photo-1590650516494-0c8e4a4dd67e",
    label: "two colleagues in conversation at a desk",
    credit: "LinkedIn Sales Solutions",
    keywords: ["desk","workspace","office"],
  },
  {
    id: "photo-1713946598691-173f44f13dc9",
    label: "sticky notes on a wall during planning",
    credit: "Vitaly Gariev",
    keywords: ["planning","ideas","process"],
  },
  {
    id: "photo-1590649681928-4b179f773bd5",
    label: "desk covered in planning papers and notes",
    credit: "LinkedIn Sales Solutions",
    keywords: ["desk","workspace","office"],
  },
  {
    id: "photo-1580934174026-8142803ebb5b",
    label: "whiteboard with sticky notes and diagrams",
    credit: "Paper Textures",
    keywords: ["planning","ideas","process"],
  },
  {
    id: "photo-1503551723145-6c040742065b-v2",
    label: "notebook and sticky notes beside a laptop",
    credit: "Patrick Perkins",
    keywords: ["laptop","work","remote","notes","planning","writing","ideas","process"],
  },
  {
    id: "photo-1568219557405-376e23e4f7cf",
    label: "planning board covered in notes",
    credit: "Hugo Rocha",
    keywords: ["office","work","business"],
  },
  {
    id: "photo-1507925921958-8a62f3d1a50d",
    label: "headphones resting on a desk",
    credit: "Kelly Sikkema",
    keywords: ["desk","workspace","office"],
  },
  {
    id: "photo-1546435770-a3e426bf472b",
    label: "person wearing headphones at a laptop",
    credit: "Tomasz Gawłowski",
    keywords: ["laptop","work","remote"],
  },
  {
    id: "photo-1484704849700-f032a568e944",
    label: "headphones and a laptop on a desk",
    credit: "Lee  Campbell",
    keywords: ["laptop","work","remote","desk","workspace","office"],
  },
  {
    id: "photo-1610041321327-b794c052db27",
    label: "person with headphones at a computer",
    credit: "Fausto Sandoval",
    keywords: ["office","work","business"],
  },
  {
    id: "photo-1556196148-1fb724238998",
    label: "headphones, notebook and laptop on a desk",
    credit: "Dan Farrell",
    keywords: ["laptop","work","remote","notes","planning","writing","desk","workspace","office"],
  },
  {
    id: "photo-1542435503-956c469947f6",
    label: "hands writing notes in a planner",
    credit: "Jess Bailey",
    keywords: ["planning","schedule","time"],
  },
  {
    id: "photo-1517842645767-c639042777db",
    label: "notebook and pen on a desk with coffee",
    credit: "David Travis",
    keywords: ["notes","planning","writing","coffee","break","desk","workspace","office"],
  },
  {
    id: "photo-1632772998001-cc9bf6f7c852",
    label: "desk with a planner, pen and laptop",
    credit: "2H Media",
    keywords: ["laptop","work","remote","desk","workspace","office","planning","schedule","time"],
  },
  {
    id: "photo-1508873699372-7aeab60b44ab",
    label: "open planner with a pen on a wooden desk",
    credit: "Dose Media",
    keywords: ["desk","workspace","office","planning","schedule","time"],
  },
  {
    id: "photo-1658279366796-e0c28623cd27",
    label: "notes and pens laid out on a desk",
    credit: "Kelly Sikkema",
    keywords: ["desk","workspace","office"],
  },
  {
    id: "photo-1534330207526-8e81f10ec6fc",
    label: "person standing at a window looking out",
    credit: "Sasha  Freemind",
    keywords: ["thinking","focus","quiet"],
  },
  {
    id: "photo-1603136324205-01cdebce04ab",
    label: "person at a window in soft light",
    credit: "abdullah ali",
    keywords: ["thinking","focus","quiet"],
  },
  {
    id: "photo-1509029032154-54ba8b3216d4",
    label: "person thinking by a window",
    credit: "Laurenz Kleinheider",
    keywords: ["thinking","focus","quiet"],
  },
  {
    id: "photo-1426024084828-5da21e13f5dc",
    label: "hand writing in a calendar",
    credit: "Firmbee.com",
    keywords: ["calendar","schedule","time"],
  },
  {
    id: "photo-1588058365815-c96ac30ee30f",
    label: "calendar page with a pen",
    credit: "Plann",
    keywords: ["calendar","schedule","time"],
  },
  {
    id: "photo-1518611507436-f9221403cca2",
    label: "smartphone and laptop on a light desk",
    credit: "Daniel Fazio",
    keywords: ["laptop","work","remote","desk","workspace","office"],
  },
];

/** Fallback used when nothing scores — a neutral business/office image. */
const DEFAULT_PHOTO = THUMBNAIL_PHOTOS[0]!;

const UNSPLASH_BASE = "https://images.unsplash.com";
/** 16:9 to match the `aspect-video` / `h-48` thumbnail containers. */
const THUMBNAIL_WIDTH = 1200;
const THUMBNAIL_HEIGHT = 675;

/** Build the CDN URL for a thumbnail photo id. */
export function thumbnailUrl(photoId: string): string {
  return `${UNSPLASH_BASE}/${photoId}?w=${THUMBNAIL_WIDTH}&h=${THUMBNAIL_HEIGHT}&fit=crop&auto=format&q=80`;
}

/**
 * The photo ids already used by `urls`.
 *
 * Matching on the id rather than the full URL means a 1200×675 cover and an
 * 800×450 body image of the same photo are recognised as the same photo —
 * otherwise the exclusion silently misses every resized variant.
 */
function usedPhotoIds(urls: Iterable<string>): Set<string> {
  const ids = new Set<string>();
  for (const url of urls) {
    const photo = THUMBNAIL_PHOTOS.find((candidate) => url.includes(candidate.id));
    if (photo) ids.add(photo.id);
  }
  return ids;
}

/**
 * Deterministically choose the best-matching unused thumbnail for a post.
 *
 * Scores each photo by how many of its keywords appear in the given text, then
 * prefers one that no other post has used. Ties resolve to the earlier photo,
 * so repeated calls are stable.
 *
 * When every photo has been used the score wins again — repeating a picture is
 * bad, but having no cover is worse. That is the signal that the pool needs
 * more photos, not that this function is wrong.
 */
export function pickFeaturedImage(text: string, exclude: Iterable<string> = []): string {
  const haystack = text.toLowerCase();
  const used = usedPhotoIds(exclude);

  const scoreOf = (photo: ThumbnailPhoto): number =>
    photo.keywords.reduce(
      (total, keyword) => (haystack.includes(keyword) ? total + 1 : total),
      0,
    );

  const unused = THUMBNAIL_PHOTOS.filter((photo) => !used.has(photo.id));
  const candidates = unused.length > 0 ? unused : THUMBNAIL_PHOTOS;

  let best = candidates[0] ?? DEFAULT_PHOTO;
  let bestScore = -1;

  for (const photo of candidates) {
    const score = scoreOf(photo);
    if (score > bestScore) {
      best = photo;
      bestScore = score;
    }
  }

  return thumbnailUrl(best.id);
}

/**
 * Distinct body images for one article.
 *
 * A post asks for four to six pictures, so the prompt is handed exactly that
 * many unused URLs and told to use each at most once. Left to choose freely
 * from the whole list, a model reuses the one or two that match the topic best
 * and the same photo appears twice in a single article.
 *
 * Returns fewer than `count` when the pool runs out — the caller should pass
 * the real length through rather than promising images that do not exist.
 */
export function pickBodyImages(
  count: number,
  exclude: Iterable<string> = [],
): { url: string; label: string }[] {
  const used = usedPhotoIds(exclude);

  return THUMBNAIL_PHOTOS.filter((photo) => !used.has(photo.id))
    .slice(0, Math.max(0, count))
    .map((photo) => ({ url: thumbnailUrl(photo.id), label: photo.label }));
}

/**
 * True when `url` is one of these curated thumbnails.
 *
 * Used to tell an author-chosen cover apart from a generated fallback: the
 * editor replaces curated covers with a unique Unsplash photo on save.
 */
export function isCuratedThumbnail(url: string): boolean {
  return THUMBNAIL_PHOTOS.some((photo) => url.includes(photo.id));
}

/** Human-readable list injected into AI prompts so the model picks a valid id. */
export function thumbnailPromptList(): string {
  return THUMBNAIL_PHOTOS.map(
    (photo) => `- ${thumbnailUrl(photo.id)}  (${photo.label})`,
  ).join("\n");
}
