import { matchingChoice, ResolvedValues } from '../node-config/node-configuration';
import { SchemaType } from '../schema/definition/schema-definition';
import { parseBooleanValue } from '../schema/definition/schema-simple-type';
import { node } from './control-dom';
import { TranslationKey } from '../i18n';

let nextId = 0;

export function valueControl(options: ResolvedValues | undefined, value: string, type: SchemaType,
  label: (key: TranslationKey, values?: Record<string, string>) => string) {
  const control = type === SchemaType.Boolean ? node('input') : options?.restrictValues ? node('select') : node('input');
  const extra = node('span');
  if (control instanceof HTMLInputElement && type === SchemaType.Boolean) {
    control.type = 'checkbox';
    control.checked = parseBooleanValue(value) === true;
  } else if (control instanceof HTMLSelectElement && options) {
    const selected = matchingChoice(options, value, type);
    if (selected < 0) {
      const current = node('option', label("currentValue", { value }));
      current.dataset.currentValue = value;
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
  let latestValue = value;
  let latestPresent = true;
  const refresh = (current: string, present = true) => {
    latestValue = current;
    latestPresent = present;
    if (control instanceof HTMLInputElement && control.type === 'checkbox') {
      control.checked = parseBooleanValue(current) === true;
    }
    notice.textContent = present && options?.restrictValues && matchingChoice(options, current, type) < 0
      ? label("unlistedValueNotice")
      : '';
    extra.hidden = !notice.textContent;
  };
  const setValue = (current: string, present = true) => {
    if (control instanceof HTMLSelectElement && options) {
      control.querySelector('option[data-current-value]')?.remove();
      const selected = matchingChoice(options, current, type);
      options.values.forEach((choice, index) => { control.options[index].value = choice.value; });
      if (selected < 0) {
        const option = node('option', label("currentValue", { value: current }));
        option.dataset.currentValue = current;
        option.value = current;
        option.disabled = true;
        control.prepend(option);
      } else {
        control.options[selected].value = current;
      }
      control.value = current;
    } else if (control instanceof HTMLInputElement && control.type !== 'checkbox') {
      const displayed = current.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
      if (control.value !== displayed) control.value = displayed;
    }
    refresh(current, present);
  };
  refresh(value);
  const relocalize = () => {
    const current = control.querySelector<HTMLOptionElement>('option[data-current-value]');
    if (current) current.textContent = label("currentValue",
      { value: current.dataset.currentValue ?? '' });
    refresh(latestValue, latestPresent);
  };
  return { control, extra, refresh, setValue, relocalize };
}
