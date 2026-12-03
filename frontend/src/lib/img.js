// Brand photos ship in three widths: name-640.jpg, name-960.jpg, name.jpg (1320).
// Photos uploaded in Studio live on the API as id.jpg (1800px) and id-sm.jpg (720px).
// srcSet() lets the browser pick the smallest file that's still sharp for the screen.
const BRAND_JPG = /^\/brand\/[\w-]+\.jpg$/;
const MEDIA_JPG = /\/api\/media\/[0-9a-f]{24}\.jpg$/;

export function srcSet(src) {
  if (!src) return undefined;
  if (MEDIA_JPG.test(src)) return `${src.slice(0, -4)}-sm.jpg 720w, ${src} 1800w`;
  if (!BRAND_JPG.test(src)) return undefined;
  const base = src.slice(0, -4);
  return `${base}-640.jpg 640w, ${base}-960.jpg 960w, ${src} 1320w`;
}

// Smallest variant, for thumbnails.
export function thumb(src) {
  if (src && MEDIA_JPG.test(src)) return `${src.slice(0, -4)}-sm.jpg`;
  return src && BRAND_JPG.test(src) ? `${src.slice(0, -4)}-640.jpg` : src;
}
