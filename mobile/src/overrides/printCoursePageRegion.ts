import { Native } from '../native';

/** The website prints a page region from a hidden frame, which an iPhone app can't do. */
export async function printCoursePageRegion(region: HTMLElement | null): Promise<void> {
  if (!region) return;
  const sheet = document.createElement('div');
  sheet.id = 'app-print';
  sheet.appendChild(region.cloneNode(true));
  document.body.appendChild(sheet);
  document.body.classList.add('app-printing');
  try {
    await Native.print();
  } finally {
    document.body.classList.remove('app-printing');
    sheet.remove();
  }
}
