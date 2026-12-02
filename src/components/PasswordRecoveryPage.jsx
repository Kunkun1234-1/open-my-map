import { useState } from 'react';
import { ArrowLeft, KeyRound } from 'lucide-react';
import { api } from '../api.js';
import { LanguageSwitch, useI18n } from '../i18n/index.jsx';

export default function PasswordRecoveryPage({ reset = false, token }) {
  const { t } = useI18n();
  const [status, setStatus] = useState(reset && !token ? 'invalid' : 'ready');
  const [errorKey, setErrorKey] = useState('');
  const busy = status === 'busy';
  const showForm = status === 'ready' || busy;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const password = fields.get('password');
    if (reset && password !== fields.get('confirm')) {
      setErrorKey('login.passwordMismatch');
      return;
    }
    setErrorKey('');
    setStatus('busy');
    try {
      if (reset) {
        await api.resetPassword(token, password);
        window.history.replaceState(window.history.state, '', window.location.pathname);
      } else {
        await api.forgotPassword(fields.get('email').trim());
      }
      setStatus('done');
    } catch (error) {
      if (reset && error.body?.code === 'RESET_TOKEN_INVALID') {
        setStatus('invalid');
        return;
      }
      setStatus('ready');
      if (error.status === 429) setErrorKey('recovery.throttled');
      else if (error.status === 503) setErrorKey('recovery.unavailable');
      else setErrorKey('recovery.failed');
    }
  }

  let title = reset ? 'resetTitle' : 'forgotTitle';
  let hint = reset ? 'resetHint' : 'forgotHint';
  if (status === 'invalid') {
    title = 'invalidTitle';
    hint = 'invalidHint';
  } else if (status === 'done') {
    title = reset ? 'updatedTitle' : 'sentTitle';
    hint = reset ? 'updatedHint' : 'sentHint';
  }

  return (
    <main className="admin-login-page">
      <section className="admin-login-card" aria-labelledby="recovery-title">
        <div className="login-card-top">
          <span className="admin-login-logo"><KeyRound size={24} aria-hidden="true" /></span>
          <LanguageSwitch />
        </div>
        <div className="admin-login-brand">Open My Map</div>
        <h1 id="recovery-title" aria-live="polite">{t('recovery.' + title)}</h1>
        <p>{t('recovery.' + hint)}</p>
        {errorKey && <div className="inline-error" role="alert">{t(errorKey)}</div>}
        {showForm && <form onSubmit={submit}>
          {reset ? <>
            <label>{t('recovery.newPassword')}
              <input autoFocus type="password" name="password" autoComplete="new-password" required minLength={6} maxLength={128} placeholder={t('recovery.passwordLength')} />
            </label>
            <label>{t('login.confirmPassword')}
              <input type="password" name="confirm" autoComplete="new-password" required minLength={6} maxLength={128} />
            </label>
          </> : <label>{t('login.email')}
            <input autoFocus type="email" name="email" autoComplete="email" placeholder="you@example.com" required />
          </label>}
          <button type="submit" className="admin-primary-button" disabled={busy}>
            {busy ? t('common.loading') : t(reset ? 'recovery.save' : 'recovery.send')}
          </button>
        </form>}
        {status === 'invalid' && <a className="admin-primary-button" href="/forgot-password">{t('recovery.requestNew')}</a>}
        <a className="admin-text-button login-back" href="/login"><ArrowLeft size={16} />{t('recovery.back')}</a>
      </section>
    </main>
  );
}
