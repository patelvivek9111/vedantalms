/** A full-screen message drawn without the website's code, for when that code can't help. */
export function showNotice({ title, text, button, onPress }: { title: string; text: string; button?: string; onPress?: () => void }): void {
  document.getElementById('app-notice')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'app-notice';
  sheet.className = 'ms-theme';
  sheet.setAttribute('role', 'alertdialog');
  sheet.setAttribute('aria-labelledby', 'app-notice-title');

  const box = document.createElement('div');
  const heading = document.createElement('h1');
  heading.id = 'app-notice-title';
  heading.textContent = title;
  const body = document.createElement('p');
  body.textContent = text;
  box.append(heading, body);
  if (button) {
    const action = document.createElement('button');
    action.type = 'button';
    action.textContent = button;
    action.addEventListener('click', () => onPress?.());
    box.append(action);
  }
  sheet.append(box);
  document.body.append(sheet);
}
