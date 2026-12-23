// # Login — sign in or create an account
let mode = 'login';
const form = document.querySelector('#login-form'),
  errorBox = document.querySelector('#login-error'),
  password = document.querySelector('#password');

// # Login — redirect returning members
async function checkSession() {
  try {
    const r = await fetch('/api/session');
    const data = await r.json();
    if (data.user) location.replace('/index.html');
  } catch {}
}

// # Login — switch between sign-in and registration
function setMode(next) {
  mode = next;
  const signup = mode === 'register';
  document.querySelector('#form-eyebrow').textContent = signup ? 'GET STARTED' : 'WELCOME BACK';
  document.querySelector('#form-title').textContent = signup ? 'Create your account' : 'Sign in to FORM';
  document.querySelector('#form-subtitle').textContent = signup
    ? 'A little progress starts here.'
    : 'Pick up where you left off.';
  document.querySelector('#name-field').hidden = !signup;
  document.querySelector('#name').required = signup;
  password.autocomplete = signup ? 'new-password' : 'current-password';
  const submit = document.querySelector('#submit-button');
  submit.textContent = signup ? 'Create account ' : 'Sign in ';
  submit.append(Object.assign(document.createElement('span'), { textContent: '→' }));
  const prompt = document.querySelector('#signup-prompt');
  const switcher = Object.assign(document.createElement('button'), {
    id: 'switch-mode',
    type: 'button',
    textContent: signup ? 'Sign in' : 'Create an account',
  });
  prompt.replaceChildren(signup ? 'Already have an account? ' : 'New to FORM? ', switcher);
  errorBox.textContent = '';
}
// # Switch between registration and sign-in
document.querySelector('#signup-prompt').addEventListener('click', (e) => {
  if (e.target.id === 'switch-mode') setMode(mode === 'register' ? 'login' : 'register');
});

// # Login — submit credentials or register a new account
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!form.reportValidity()) return;
  const button = document.querySelector('#submit-button');
  button.disabled = true;
  errorBox.textContent = '';
  try {
    const payload = {
      email: document.querySelector('#email').value,
      password: password.value,
    };
    if (mode === 'register') payload.name = document.querySelector('#name').value;
    const response = await fetch(`/api/${mode}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not sign in.');
    location.href = '/index.html';
  } catch (err) {
    errorBox.textContent = err.message || 'Could not reach the server. Make sure it is running.';
  } finally {
    button.disabled = false;
  }
});
// # Toggle password visibility without changing the value
document.querySelector('#toggle-password').addEventListener('click', (e) => {
  const show = password.type === 'password';
  password.type = show ? 'text' : 'password';
  e.currentTarget.textContent = show ? 'Hide' : 'Show';
  e.currentTarget.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});
checkSession();
