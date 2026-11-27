const SVG_NS = 'http://www.w3.org/2000/svg';

function icon(name, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function previewCanvas(selected = false) {
  const canvas = document.createElement('canvas');
  canvas.className = selected ? 'dropdown-preview selected-preview' : 'dropdown-preview option-preview';
  canvas.width = selected ? 96 : 120;
  canvas.height = 96;
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

/** Keep native select state/events while rendering the same popover field everywhere. */
export function enhanceDropdowns(selects, { bindPopover, renderPreview } = {}) {
  const records = [];
  for (const select of selects) {
    if (!select?.id || select.tagName !== 'SELECT' || select.dataset.dropdownEnhanced === 'true') continue;
    select.dataset.dropdownEnhanced = 'true';
    select.hidden = true;
    select.setAttribute('aria-hidden', 'true');
    select.tabIndex = -1;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = `${select.id}-trigger`;
    trigger.className = 'dropdown-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', `${select.id}-popover`);
    trigger.setAttribute('popovertarget', `${select.id}-popover`);
    const selectedPreview = select.id === 'symbol-set' ? previewCanvas(true) : null;
    if (selectedPreview) trigger.append(selectedPreview);
    const value = document.createElement('span');
    value.id = `${select.id}-value`;
    value.className = 'dropdown-value';
    trigger.append(value, icon('chevron', 'icon dropdown-chevron'));
    const label = Array.from(document.querySelectorAll('label[for]')).find(item => item.htmlFor === select.id);
    const labelText = label?.textContent.trim() || select.getAttribute('aria-label') || select.id;
    if (label) {
      if (!label.id) label.id = `${select.id}-label`;
      label.htmlFor = trigger.id;
      trigger.setAttribute('aria-labelledby', `${label.id} ${value.id}`);
    }
    select.insertAdjacentElement('afterend', trigger);
    select.parentElement?.classList.add('dropdown-wrap');
    const popover = document.createElement('div');
    popover.id = `${select.id}-popover`;
    popover.className = 'dropdown-popover';
    popover.dataset.dropdownPopover = select.id;
    popover.setAttribute('popover', 'auto');
    popover.setAttribute('role', 'listbox');
    popover.setAttribute('aria-label', labelText);
    const options = Array.from(select.options, option => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dropdown-option';
      button.dataset.value = option.value;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', 'false');
      const preview = selectedPreview ? previewCanvas() : null;
      if (preview) button.append(preview);
      const text = document.createElement('span');
      text.className = 'dropdown-option-label';
      text.textContent = option.label;
      button.append(text, icon('check', 'icon dropdown-check'));
      button.addEventListener('click', () => {
        if (select.disabled || option.disabled) return;
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        syncRecord(record);
        if (popover.matches(':popover-open')) popover.hidePopover();
        trigger.focus({ preventScroll: true });
      });
      popover.append(button);
      return { option, button, text, preview };
    });
    document.body.append(popover);
    const record = { select, trigger, popover, value, selectedPreview, label, labelText, options };
    records.push(record);
    select.addEventListener('change', () => syncRecord(record));
    bindPopover?.(trigger.id, popover.id, { align: 'start', matchWidth: true, minWidth: select.id === 'symbol-set' ? 304 : 224 });
    syncRecord(record);
  }

  function syncRecord(record) {
    const { select, trigger, popover, value, selectedPreview, label, labelText, options } = record;
    const selected = select.selectedOptions[0] || select.options[0];
    value.textContent = selected?.label || '';
    trigger.disabled = select.disabled;
    trigger.setAttribute('aria-disabled', String(select.disabled));
    if (!label) trigger.setAttribute('aria-label', `${labelText}: ${value.textContent}`);
    for (const item of options) {
      item.button.setAttribute('aria-selected', String(item.option === selected));
      item.button.disabled = select.disabled || item.option.disabled;
      item.button.setAttribute('aria-disabled', String(item.button.disabled));
      item.text.textContent = item.option.label;
      if (item.preview && renderPreview) renderPreview(item.preview, select.id, item.option.value);
    }
    if (selectedPreview && selected && renderPreview) renderPreview(selectedPreview, select.id, selected.value);
    if (select.disabled && popover.matches(':popover-open')) popover.hidePopover();
  }

  return { sync() { records.forEach(syncRecord); } };
}
