import { toast } from 'react-toastify';
import { Native } from './native';
import { fetchServerFile, isServerFile, knownBlob, openBlob, openServerFile, trackBlobUrls } from './files';

/**
 * The website downloads, prints and opens tabs the way a browser does. An app has no downloads bar,
 * tabs or print menu, so the same calls are answered by the phone here and no screen has to change.
 */
function report(work: Promise<unknown>): void {
  work.catch((error) => {
    console.error('[app]', error);
    toast.error('That file could not be opened. Please try again.');
  });
}

/** True when the app took care of the link. */
function openLink(href: string, name?: string): boolean {
  const blob = href.startsWith('blob:') ? knownBlob(href) : undefined;
  if (blob) {
    report(openBlob(blob, name));
    return true;
  }
  if (isServerFile(href)) {
    report(openServerFile(href, name));
    return true;
  }
  return false;
}

/** Many file links show the file's name as their text. */
function fileNameIn(link: HTMLAnchorElement): string | undefined {
  const text = (link.textContent || '').trim();
  return /^[^\n]{1,120}\.[a-z0-9]{2,5}$/i.test(text) ? text : undefined;
}

/** A stand-in for a new tab: some screens open an empty one first and give it an address later. */
function emptyTab(): Window {
  const location = {};
  const open = (href: string) => {
    if (!openLink(href)) window.location.assign(href);
  };
  Object.defineProperty(location, 'href', { set: open });
  Object.assign(location, { assign: open, replace: open });
  return { location, close() {}, focus() {}, closed: false, opener: null } as unknown as Window;
}

/** Private pictures rely on the website's cookie. Here they are asked for again with the sign-in. */
const pictures = new Map<string, Promise<string>>();

function loadPrivatePicture(event: Event): void {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !isServerFile(image.src) || image.dataset.appRetried === image.src) return;
  const source = image.src;
  image.dataset.appRetried = source;
  event.stopImmediatePropagation();
  let picture = pictures.get(source);
  if (!picture) {
    picture = fetchServerFile(source).then(async (response) => URL.createObjectURL(await response.blob()));
    pictures.set(source, picture);
  }
  picture.then(
    (url) => {
      if (image.src === source) image.src = url;
    },
    () => {
      pictures.delete(source);
      // Let the screen show its own fallback.
      image.dispatchEvent(new Event('error'));
    }
  );
}

export function installBrowserStandIns(): void {
  trackBlobUrls();

  window.print = () => report(Native.print());

  const openWindow = window.open.bind(window);
  window.open = (url?: string | URL, target?: string, features?: string) => {
    const href = String(url || '');
    if (!href || href === 'about:blank') return emptyTab();
    if (openLink(new URL(href, window.location.href).href)) return emptyTab();
    return openWindow(href, target, features);
  };

  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function clickLink(this: HTMLAnchorElement) {
    if (!openLink(this.href, this.download || undefined)) click.call(this);
  };

  document.addEventListener(
    'click',
    (event) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link?.href || !openLink(link.href, link.download || fileNameIn(link))) return;
      event.preventDefault();
    },
    true
  );

  window.addEventListener('error', loadPrivatePicture, true);
}
