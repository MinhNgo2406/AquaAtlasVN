import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import ThemeToggle from './ThemeToggle.jsx';

const ACCOUNTS_KEY = 'aqua-atlas-demo-accounts';

async function hashPassword(password, salt) {
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readAccounts() {
  try {
    const accounts = JSON.parse(localStorage.getItem(ACCOUNTS_KEY));
    return Array.isArray(accounts) ? accounts : [];
  } catch {
    return [];
  }
}

async function migrateLegacyAccount(email, password) {
  const account = readAccounts().find((item) => item.email === email);
  if (!account || await hashPassword(password, account.salt) !== account.passwordHash) return null;

  const response = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ name: account.name, email: account.email, password }),
  });
  const data = await response.json();
  return response.ok ? data.user : null;
}

export default function AuthPage({ onSuccess, onPasswordReset, onExit, themeMode, onToggleTheme }) {
  const [resetToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('reset'));
  const [mode, setMode] = useState(resetToken ? 'reset' : 'login');
  const [success, setSuccess] = useState('');
  const recovery = mode === 'forgot' || mode === 'reset';

  useEffect(() => {
    if (resetToken) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [resetToken]);
  const [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setMessage('');
    setSuccess('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setSuccess('');

    try {
      if (recovery) {
        if (mode === 'reset' && form.password !== form.confirmPassword) {
          setMessage('Hai mật khẩu chưa khớp.');
          return;
        }
        const path = mode === 'forgot' ? 'forgot-password' : 'reset-password';
        const payload = mode === 'forgot' ? { email: form.email } : { token: resetToken, password: form.password };
        const result = await apiRequest(`/api/auth/${path}`, { method: 'POST', body: JSON.stringify(payload) });
        setSuccess(result.message);
        if (mode === 'reset') {
          onPasswordReset();
          setMode('login');
          setForm({ name: '', email: '', password: '', confirmPassword: '' });
        }
        return;
      }

      if (mode === 'register') {
        if (form.password.length < 8) {
          setMessage('Mật khẩu cần có ít nhất 8 ký tự.');
          return;
        }
        if (form.password !== form.confirmPassword) {
          setMessage('Hai mật khẩu chưa khớp.');
          return;
        }
        const email = form.email.trim().toLocaleLowerCase('vi');
        const response = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ name: form.name.trim(), email, password: form.password }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Không tạo được tài khoản.');
        onSuccess(data.user);
        return;
      }

      const username = form.email.trim().toLocaleLowerCase('vi');
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: username, password: form.password }),
      });
      const data = await response.json();
      if (response.ok) {
        onSuccess(data.user);
        return;
      }

      const migratedUser = await migrateLegacyAccount(username, form.password);
      if (migratedUser) {
        onSuccess(migratedUser);
        return;
      }
      setMessage(data.error || 'Email hoặc mật khẩu chưa đúng.');
    } catch (error) {
      setMessage(error instanceof TypeError
        ? 'Chưa kết nối được máy chủ. Hãy kiểm tra Docker và thử lại.'
        : error.message || 'Có lỗi xảy ra. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  function changeMode(nextMode) {
    setMode(nextMode);
    setMessage('');
    setSuccess('');
    setForm((current) => ({ ...current, password: '', confirmPassword: '' }));
  }

  const titles = {
    login: 'Đăng nhập',
    register: 'Tạo tài khoản khách',
    forgot: 'Quên mật khẩu',
    reset: 'Tạo mật khẩu mới',
  };
  const submitLabels = {
    login: 'Đăng nhập',
    register: 'Tạo tài khoản và vào trang chủ',
    forgot: 'Gửi liên kết đặt lại',
    reset: 'Lưu mật khẩu mới',
  };

  return (
    <main className="admin-page admin-login-page">
      <section className="admin-login auth-card">
        <div className="auth-top-actions"><a className="admin-back-link" href="/" onClick={(event) => { event.preventDefault(); onExit(); }}>← Về website</a><ThemeToggle mode={themeMode} onToggle={onToggleTheme} /></div>
        <div className="eyebrow"><span /> AQUAATLAS VIETNAM</div>
        <h1>{titles[mode]}</h1>
        {!recovery && <div className="auth-tabs" role="tablist" aria-label="Chọn đăng nhập hoặc tạo tài khoản">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'selected' : ''} onClick={() => changeMode('login')}>Đăng nhập</button>
          <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'selected' : ''} onClick={() => changeMode('register')}>Tạo tài khoản khách</button>
        </div>}
        <form className="auth-form" onSubmit={handleSubmit}>
          {mode === 'register' && <label>Họ tên<input autoComplete="name" value={form.name} onChange={(event) => update('name', event.target.value)} required /></label>}
          {mode !== 'reset' && <label>{mode === 'login' ? 'Email hoặc tên đăng nhập admin' : 'Email'}<input type={mode === 'login' ? 'text' : 'email'} autoComplete="username" value={form.email} onChange={(event) => update('email', event.target.value)} required /></label>}
          {mode !== 'forgot' && <label>Mật khẩu<input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'login' ? undefined : 8} maxLength={128} value={form.password} onChange={(event) => update('password', event.target.value)} required /></label>}
          {(mode === 'register' || mode === 'reset') && <label>Nhập lại mật khẩu<input type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(event) => update('confirmPassword', event.target.value)} required /></label>}
          {message && <p className="admin-error" role="alert">{message}</p>}
          {success && <p role="status">{success}</p>}
          <button className="admin-primary" type="submit" disabled={busy}>{busy ? 'Đang xử lý…' : submitLabels[mode]}</button>
          {(mode === 'login' || mode === 'reset') && <button type="button" className="admin-secondary" disabled={busy} onClick={() => changeMode('forgot')}>Quên mật khẩu?</button>}
          {recovery && <button type="button" className="admin-secondary" disabled={busy} onClick={() => changeMode('login')}>Về đăng nhập</button>}
        </form>
      </section>
    </main>
  );
}
