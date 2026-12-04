(() => {
  'use strict';
  const form = document.querySelector('.upgrade-builder');
  if (!form) return;
  const out = form.querySelector('[data-upgrade-review]');
  const send = form.querySelector('[data-upgrade-send]');
  const input = (name) => form.elements.namedItem(name);
  const price = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS' });
  const review = () => {
    const selected = input('resident').selectedOptions[0];
    const email = selected?.dataset.email || '';
    const hours = Number(input('hours').value);
    const contract = input('labor_mode').value === 'contract_scenes';
    const compatible = input('compatible').checked;
    let hardware = 0;
    const picked = [];
    let valid = Number.isInteger(hours) && hours >= 0 && hours <= 16 && input('hours').value !== '';
    for (const item of form.querySelectorAll('[data-unit-cents]')) {
      const quantity = Number(item.value);
      valid = valid && item.value !== '' && Number.isInteger(quantity) && quantity >= 0 && quantity <= 30;
      hardware += quantity * Number(item.dataset.unitCents);
      if (quantity > 0) picked.push(item.name.slice(9, -1));
    }
    const labor = hours === 0 ? 0 : contract ? hours * 25000 : 59800 + (hours - 1) * 39800;
    valid = valid && hardware + labor > 0 && (!contract || (input('contract_verified').checked && hardware === 0));
    const kind = input('work_type').value;
    valid = valid && (kind === 'general' || (kind === 'scene_only' && hardware === 0 && hours > 0)
      || (kind === 'ac_ir' && picked.includes('sensibo'))
      || (kind === 'glass_socket' && ['socket1', 'socket2', 'usb'].some(id => picked.includes(id))));
    const net = hardware + labor;
    const gross = net + Math.round(net * 18 / 100);
    input('reviewed_email').value = email;
    input('reviewed_total').value = valid ? String(gross) : '';
    if (send) send.disabled = !valid || !email || /@i-feel\.co\.il$/i.test(email) || !compatible || !input('scope').value.trim();
    out.textContent = email && valid
      ? 'לדייר: ' + email + ' | ציוד: ' + price.format(hardware / 100) + ' | עבודה: ' + price.format(labor / 100)
        + ' | סה״כ כולל מע״מ: ' + price.format(gross / 100) + '. עותק לאריק ולטכנאי השולח בלבד.'
      : 'בחרו דייר ועבודה או ציוד כדי להציג את הנמען והמחיר לפני שליחה.';
  };
  form.addEventListener('input', review);
  form.addEventListener('change', review);
  form.addEventListener('submit', review);
  review();
})();
