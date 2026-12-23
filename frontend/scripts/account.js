'use strict';
(() => {
  const get = (id) => document.getElementById(id);
  const panel = get('security-panel');
  const message = get(panel ? 'security-message' : 'recovery-message');
  async function request(action, params) {
    const method = { status: 'GET', password: 'PUT', delete: 'DELETE' }[action] || 'POST';
    const response = await fetch('/api/' + (panel ? 'account/' : '') + action, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: params ? JSON.stringify(params) : undefined,
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Request failed.');
    return data;
  }
  async function status() {
    const data = await request('status');
    get('verification-status').textContent = data.verified
      ? 'Email verified.'
      : data.mail
        ? 'Email verification pending.'
        : 'Email delivery is disabled. Save an offline recovery key before signing out.';
    get('verify-tools').hidden = data.verified || !data.mail;
  }
  async function perform(action, button, form) {
    button.disabled = true;
    message.textContent = 'Working…';
    try {
      const payload = form ? Object.fromEntries(new FormData(form)) : {};
      const data = await request(action, payload);
      form?.reset();
      if (data.logout) {
        location.replace('/login.html');
        return;
      }
      if (panel && !panel.open) return;
      message.textContent = [data.message, data.key].filter(Boolean).join('\n');
      if (action === 'verify') await status();
      if (action === 'reset') get('password').value = '';
    } catch (err) {
      message.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  }
  function bind(form, action) {
    form.onsubmit = (e) => {
      e.preventDefault();
      perform(action, form.querySelector('button'), form);
    };
  }
  if (!panel) {
    bind(get('forgot-form'), 'forgot');
    bind(get('reset-form'), 'reset');
    return;
  }
  get('security-open').onclick = async () => {
    panel.showModal();
    try {
      await status();
    } catch (e) {
      message.textContent = e.message;
    }
  };
  get('security-close').onclick = () => panel.close();
  panel.onclose = () => {
    message.textContent = '';
    panel.querySelectorAll('form').forEach((f) => f.reset());
    panel.querySelectorAll('details').forEach((d) => (d.open = false));
  };
  get('request-verification').onclick = (e) => perform('send', e.currentTarget);
  panel.querySelectorAll('form').forEach((form) => bind(form, form.dataset.action));
})();
