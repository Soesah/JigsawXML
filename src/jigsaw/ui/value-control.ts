import { matchingChoice, ResolvedValues } from '../node-config/node-configuration';
import { SchemaType } from '../schema/definition/schema-definition';
import { parseBooleanValue } from '../schema/definition/schema-simple-type';
import { node } from './control-dom';

let nextId = 0;

export function valueControl(options: ResolvedValues | undefined, value: string, type: SchemaType, locale: 'en' | 'nl') {
  const control = type === SchemaType.Boolean ? node('input') : options?.restrictValues ? node('select') : node('input');
  const extra = node('span');
  if (control instanceof HTMLInputElement && type === SchemaType.Boolean) {
    control.type = 'checkbox';
    control.checked = parseBooleanValue(value) === true;
  } else if (control instanceof HTMLSelectElement && options) {
    const selected = matchingChoice(options, value, type);
    if (selected < 0) {
      const current = node('option', locale === 'nl' ? `Huidige waarde: ${value}` : `Current value: ${value}`);
      current.value = value;
      current.disabled = true;
      current.selected = true;
      control.append(current);
    }
    options.values.forEach((choice, index) => {
      const option = node('option', choice.name);
      option.value = index === selected ? value : choice.value;
      option.selected = index === selected;
      control.append(option);
    });
  } else if (control instanceof HTMLInputElement) {
    control.type = 'text';
    control.value = value.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
    const hints: Partial<Record<SchemaType, string>> = {
      [SchemaType.Decimal]: '12.5',
      [SchemaType.Float]: '1.2E3',
      [SchemaType.Duration]: 'P1DT2H',
      [SchemaType.DateTime]: 'YYYY-MM-DDThh:mm:ss',
      [SchemaType.Time]: 'hh:mm:ss',
      [SchemaType.Date]: 'YYYY-MM-DD',
    };
    if (hints[type]) control.placeholder = hints[type]!;
    if (type === SchemaType.Decimal) control.inputMode = 'decimal';
    if (options) {
      const list = node('datalist');
      list.id = `jigsaw-value-list-${++nextId}`;
      options.values.forEach(choice => {
        const option = node('option', choice.name);
        option.value = choice.value;
        list.append(option);
      });
      control.setAttribute('list', list.id);
      extra.append(list);
    }
  }
  const notice = node('small');
  notice.id = `jigsaw-value-notice-${++nextId}`;
  notice.setAttribute('role', 'status');
  control.setAttribute('aria-describedby', notice.id);
  extra.append(notice);
  const refresh = (current: string, present = true) => {
    if (control instanceof HTMLInputElement && control.type === 'checkbox') {
      control.checked = parseBooleanValue(current) === true;
    }
    notice.textContent = present && options?.restrictValues && matchingChoice(options, current, type) < 0
      ? locale === 'nl' ? 'Deze waarde staat niet in de keuzelijst en blijft behouden totdat u een andere kiest.'
        : 'This value is not in the configured choices and is preserved until you choose another.'
      : '';
    extra.hidden = !notice.textContent;
  };
  refresh(value);
  return { control, extra, refresh };
}
