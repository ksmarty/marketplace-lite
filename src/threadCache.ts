// Whether Facebook already has a thread for a listing, remembered on the
// device. The answer costs a render of the listing page, so a listing is only
// ever asked about once; a "yes" is kept forever, a "no" for a week.
const KEY = "ml.threads";

type Answer = { at: number; messaged: boolean };
type Book = Record<string, Answer>;

function read(): Book {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Book) : {};
  } catch {
    return {};
  }
}

function write(book: Book) {
  try {
    localStorage.setItem(KEY, JSON.stringify(book));
  } catch {
    /* storage full or blocked */
  }
}

export function knownThread(listingId: string): boolean | null {
  if (!listingId) return null;
  const hit = read()[listingId];
  if (!hit) return null;
  if (hit.messaged) return true;
  return Date.now() - hit.at < 7 * 86400000 ? false : null;
}

export function rememberThread(listingId: string, messaged: boolean) {
  if (!listingId) return;
  const book = read();
  book[listingId] = { at: Date.now(), messaged };
  write(book);
}
