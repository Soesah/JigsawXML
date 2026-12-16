import { version } from '../../../package.json';
import logo from '../assets/front-crafter.svg';
import { Localization } from '../i18n';
import { node } from './control-dom';

export function createAboutBrand(localization: Localization, aboutTitle = true): { element: HTMLElement; refresh: () => void } {
  const element = node('div', undefined, 'jigsaw-about-brand');
  const image = node('img'); image.src = logo; image.alt = 'Front Crafter'; image.width = 56; image.height = 56;
  const text = node('div', undefined, 'jigsaw-about-brand-text');
  const name = node('h3', undefined, 'jigsaw-about-name');
  const versionLabel = node('p', undefined, 'jigsaw-about-version');
  const refresh = () => {
    name.textContent = aboutTitle ? localization.text('aboutJigsawXML') : 'JigsawXML';
    versionLabel.textContent = `${localization.text('version')} ${version}`;
  };
  text.append(name, versionLabel);
  element.append(image, text);
  refresh();
  return { element, refresh };
}
