import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { api, HISTORY_PAGE_SIZE } from '../api';
import { clearSession, logout } from '../api/client';
import { bookingAlreadyStartedError, errorMessage, passwordsMismatch, passwordValidationError } from '../api/errors';
import type { Booking, HistoryItem, Subscription, User, Workspace } from '../api/types';
import {
  bookingCloseTime, bookingDisplayStatus, bookingOpenTime, bookingPaymentWindow, canCancelBooking, canUserCancelSubscription, displayWorkspace,
  isCurrentSubscription, isRetiredWorkspace, isUpcomingBooking, money, paymentDeadlineText, statusText, subscriptionDeadlineText, venueDateTime,
} from '../booking';
import { getPaymentId, startCheckout } from '../checkout';
import { Alert, Icon, Modal, Pager, ukrainianFormValidation } from './ui';
import { ProfileDetailsEditor } from './ProfileDetailsEditor';
import { useVenueClock } from '../useVenueClock';

const passwordReuseError = 'Новий пароль має відрізнятися від поточного.';

function reusesCurrentPassword(form: FormData): boolean {
  const currentPassword = form.get('currentPassword');
  return typeof currentPassword === 'string' && currentPassword.length > 0 && currentPassword === form.get('newPassword');
}
function statusBadgeTone(status?: string): string {
  switch (status) {
    case 'CONFIRMED':
    case 'ACTIVE':
    case 'PAID':
      return 'success';
    case 'PENDING_PAYMENT':
    case 'UNPAID':
    case 'REFUND_PENDING':
      return 'warning';
    case 'CANCELLED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function ProfileModal({ user, onClose, onUser, onRepeat, onLogoutError, standalone = false }: { user: User; onClose: () => void; onUser: (u: User | null) => void; onRepeat: (w: Workspace, item: HistoryItem) => void; onLogoutError: (message: string) => void; standalone?: boolean }) {
  const [allHistory, setAllHistory] = useState<HistoryItem[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [subscriptionError, setSubscriptionError] = useState('');
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [subScope, setSubScope] = useState<'current' | 'archive'>('current');
  const [workspacesMap, setWorkspacesMap] = useState<Map<number, Workspace>>(new Map());
  const [page, setPage] = useState(0);
  const [scope, setScope] = useState<'all' | 'upcoming' | 'past' | 'cancelled'>('upcoming');
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState<'details' | 'password' | null>(null);
  const [codeStep, setCodeStep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [cancelNotice, setCancelNotice] = useState('');
  const [confirmCancel, setConfirmCancel] = useState<HistoryItem | null>(null);
  const [confirmCancelSub, setConfirmCancelSub] = useState<Subscription | null>(null);
  const [subCancelError, setSubCancelError] = useState('');
  const [subCancelNotice, setSubCancelNotice] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [paymentBookings, setPaymentBookings] = useState<Map<number, Booking> | null>(null);
  const leavingForCheckout = useRef(false);
  const detailsPanelId = useId();
  const passwordPanelId = useId();
  const passwordErrorId = useId();
  const showPasswordReuseError = edit === 'password' && !codeStep && error === passwordReuseError;
  const now = venueDateTime(useVenueClock());

  const { counts, filteredItems } = useMemo(() => {
    const upcomingList: HistoryItem[] = [];
    const pastList: HistoryItem[] = [];
    const cancelledList: HistoryItem[] = [];

    for (const item of allHistory) {
      const displayStatus = bookingDisplayStatus(item, now);
      if (displayStatus === 'CANCELLED') {
        cancelledList.push(item);
      } else if (isUpcomingBooking(item, now) || displayStatus === 'PENDING_PAYMENT') {
        upcomingList.push(item);
      } else {
        pastList.push(item);
      }
    }

    const currentList =
      scope === 'upcoming'
        ? upcomingList
        : scope === 'past'
          ? pastList
          : scope === 'cancelled'
            ? cancelledList
            : allHistory;

    return {
      counts: {
        all: allHistory.length,
        upcoming: upcomingList.length,
        past: pastList.length,
        cancelled: cancelledList.length,
      },
      filteredItems: currentList,
    };
  }, [allHistory, scope, now]);

  const totalPages = Math.ceil(filteredItems.length / HISTORY_PAGE_SIZE);
  const visiblePage = Math.min(page, Math.max(0, totalPages - 1));
  const visibleHistory = filteredItems.slice(
    visiblePage * HISTORY_PAGE_SIZE,
    (visiblePage + 1) * HISTORY_PAGE_SIZE,
  );
  const todayStr = now.slice(0, 10);
  const currentSubscriptions = subscriptions.filter(item => isCurrentSubscription(item, todayStr));
  const archiveSubscriptions = subscriptions.filter(item => !isCurrentSubscription(item, todayStr));
  const visibleSubscriptions = subScope === 'current' ? currentSubscriptions : archiveSubscriptions;
  const canConfirmCancel = confirmCancel && canCancelBooking(confirmCancel, now);
  const canConfirmCancelSub = confirmCancelSub && canUserCancelSubscription(confirmCancelSub, now);
  const needsPaymentData = visibleHistory.some(item => !item.paymentStatus ||
    (user.role === 'USER' && item.status === 'PENDING_PAYMENT' &&
      (!getPaymentId(item) || (!item.createdAt && !item.paymentDeadline))));

  useEffect(() => {
    function restoreProfile() {
      if (!leavingForCheckout.current) return;
      leavingForCheckout.current = false;
      setBusy(false);
      setRevision(value => value + 1);
    }
    window.addEventListener('pageshow', restoreProfile);
    return () => window.removeEventListener('pageshow', restoreProfile);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setHistoryError('');
    const load = async () => {
      const first = await api.history(0, 'all', signal);
      const items = [...first.content];
      for (let p = 1; p < first.totalPages; p++) {
        const next = await api.history(p, 'all', signal);
        items.push(...next.content);
      }
      if (!signal.aborted) setAllHistory(items);
    };
    load().catch(err => {
      if (!signal.aborted) setHistoryError(`Не вдалося завантажити історію бронювань. ${errorMessage(err, '')}`.trim());
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    if (!needsPaymentData) return;
    const controller = new AbortController();
    api.bookings(controller.signal, user.role === 'ADMIN' ? user.id : undefined).then(bookings => {
      if (!controller.signal.aborted) setPaymentBookings(new Map(bookings.map(booking => [booking.id, booking])));
    }).catch(() => {
      if (!controller.signal.aborted) setPaymentBookings(prev => prev ?? new Map());
    });
    return () => controller.abort();
  }, [needsPaymentData, revision, user.id, user.role]);

    useEffect(() => {
      if (user.role !== 'USER') return;
      let active = true;
      setSubscriptionError('');
      Promise.all([api.subscriptions(), api.workspaces().catch(() => [] as Workspace[])])
        .then(([items, wsList]) => {
          if (!active) return;
          setSubscriptions(items);
          setWorkspacesMap(new Map(wsList.map(w => [w.id, w])));
        })
        .catch(err => {
          if (active) setSubscriptionError(`Не вдалося завантажити абонементи. ${errorMessage(err, '')}`.trim());
        });
      return () => { active = false; };
    }, [user.role, revision]);
  useEffect(() => {
    if (confirmCancel && !canConfirmCancel) setConfirmCancel(null);
  }, [confirmCancel, canConfirmCancel]);
  useEffect(() => {
    if (confirmCancelSub && !canConfirmCancelSub) setConfirmCancelSub(null);
  }, [confirmCancelSub, canConfirmCancelSub]);
  function checkPasswordReuse(event: FormEvent<HTMLInputElement>) {
    const form = event.currentTarget.form;
    if (!form) return;
    const samePassword = reusesCurrentPassword(new FormData(form));
    setError(previous => samePassword ? passwordReuseError : previous === passwordReuseError ? '' : previous);
  }

  function openEditor(next: typeof edit) {
    setEdit(next === edit ? null : next);
    setCodeStep(false);
    setError('');
    setNotice('');
  }

  async function submitPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy || edit !== 'password') return;
    const form = new FormData(e.currentTarget); const get = (name: string) => String(form.get(name) || '');
    if (!codeStep && reusesCurrentPassword(form)) {
      setError(passwordReuseError);
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      if (!codeStep) {
        const newPassword = get('newPassword');
        const confirmNewPassword = get('confirmNewPassword');
        const validationError = passwordValidationError(newPassword) || passwordValidationError(confirmNewPassword);
        if (validationError) { setError(validationError); return; }
        if (newPassword !== confirmNewPassword) { setError(passwordsMismatch); return; }
        const currentPassword = get('currentPassword');
        await api.requestChange('password', { newPassword, confirmNewPassword, currentPassword });
        setCodeStep(true);
        setNotice('Введіть код, який надійшов на електронну адресу вашого профілю.');
      } else {
        await api.confirmChange('password', get('code'));
        clearSession(); onUser(null); onClose();
      }
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }
  async function cancel(booking: HistoryItem) {
    if (busy) return;
    setCancelError('');
    setCancelNotice('');
    if (!canCancelBooking(booking, venueDateTime())) {
      setConfirmCancel(null);
      setCancelError(bookingAlreadyStartedError);
      return;
    }
    setBusy(true);
    try {
      await api.cancel(booking.id);
      setConfirmCancel(null);
      setRevision(v => v + 1);
      setCancelNotice('Бронювання скасовано.');
    } catch (err) {
      setCancelError(errorMessage(err, 'Не вдалося скасувати бронювання.'));
    } finally {
      setBusy(false);
    }
  }
  async function cancelSubscription(sub: Subscription) {
    if (busy) return;
    setSubCancelError('');
    setSubCancelNotice('');
    if (!canUserCancelSubscription(sub, venueDateTime())) {
      setConfirmCancelSub(null);
      setSubCancelError('Абонемент можна скасувати щонайменше за 24 години до початку.');
      return;
    }
    setBusy(true);
    try {
      await api.cancelSubscription(sub.id);
      setConfirmCancelSub(null);
      setRevision(v => v + 1);
      setSubCancelNotice('Абонемент скасовано.');
    } catch (err) {
      setSubCancelError(errorMessage(err, 'Не вдалося скасувати абонемент.'));
    } finally {
      setBusy(false);
    }
  }
  async function signout() {
    setBusy(true);
    try {
      await logout();
    } catch (err) {
      onLogoutError(`Ви вийшли на цьому пристрої. Сервер не підтвердив завершення сесії. ${errorMessage(err, '')}`.trim());
    } finally {
      onUser(null);
      onClose();
    }
  }
  async function payOnline(item: HistoryItem, paymentId: number, latest: string) {
    if (busy || item.status !== 'PENDING_PAYMENT' || latest <= venueDateTime()) return;
    setBusy(true);
    setPaymentError('');
    try {
      const url = await startCheckout([paymentId], user.id);
      leavingForCheckout.current = true;
      flushSync(() => {
        setBusy(false);
        if (!standalone) onClose();
      });
      location.assign(url);
    } catch (err) {
      leavingForCheckout.current = false;
      setPaymentError(`Не вдалося відкрити оплату бронювання №${item.id}. ${errorMessage(err, 'Спробуйте ще раз.')}`);
    } finally {
      setBusy(false);
    }
  }
  const content = <>
    <div className="profile-head"><div className="avatar" aria-hidden="true">{user.name.slice(0, 1)}</div><div><h3>{user.name}</h3><p className="profile-contacts"><span><Icon name="imgProfileEmail" />{user.email}</span><span><Icon name="imgProfilePhone" />{user.phone || 'Телефон не вказаний'}</span></p></div></div>
    {!user.emailVerified && <Alert>Пошта не підтверджена. Завершіть реєстрацію за допомогою коду з листа.</Alert>}
    <div className="actions">
      <button type="button" className={`btn small${edit === 'details' ? '' : ' outline'}`} disabled={busy}
        aria-expanded={edit === 'details'} aria-controls={edit === 'details' ? detailsPanelId : undefined}
        onClick={() => openEditor('details')}>Редагувати</button>
      <button type="button" className={`btn small${edit === 'password' ? '' : ' outline'}`} disabled={busy || !user.emailVerified}
        aria-expanded={edit === 'password'} aria-controls={edit === 'password' ? passwordPanelId : undefined}
        onClick={() => openEditor('password')}>Пароль</button>
      <button className="text-button muted" disabled={busy} onClick={signout}>Вийти</button>
    </div>
    {error && !showPasswordReuseError && <Alert>{error}</Alert>}{notice && <Alert success>{notice}</Alert>}
    {edit === 'details' && <ProfileDetailsEditor id={detailsPanelId} user={user} busy={busy} onBusy={setBusy} onUser={onUser}
      onCancel={() => openEditor(null)} onSaved={() => { setEdit(null); setNotice('Дані збережено.'); }} />}
    {edit === 'password' && <form {...ukrainianFormValidation} id={passwordPanelId} className="form edit-panel" onSubmit={submitPassword} key={String(codeStep)}><h3>Зміна пароля</h3>
      {codeStep ? <label>Код із листа<input name="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" /></label> : <>
        <label>Поточний пароль<input name="currentPassword" type="password" required autoComplete="current-password" onInput={checkPasswordReuse} /></label>
        <div>
          <label>Новий пароль<input name="newPassword" type="password" minLength={8} required autoComplete="new-password"
            onInput={checkPasswordReuse} aria-invalid={showPasswordReuseError || undefined}
            aria-describedby={showPasswordReuseError ? passwordErrorId : undefined} /></label>
          {showPasswordReuseError && <p id={passwordErrorId} className="danger" role="alert">{passwordReuseError}</p>}
        </div>
        <label>Підтвердження нового пароля<input name="confirmNewPassword" type="password" required autoComplete="new-password" /></label>
      </>}
      <div className="actions"><button className="btn small" disabled={busy}>{busy ? 'Зачекайте…' : codeStep ? 'Підтвердити' : 'Надіслати код'}</button><button type="button" className="text-button" disabled={busy} onClick={() => openEditor(null)}>Скасувати</button></div>
    </form>}
    <div className="profile-history-header">
      <h3>Історія бронювань</h3>
      <div className="profile-tabs" role="tablist" aria-label="Фільтр історії бронювань">
        {(
          [
            ['upcoming', `Майбутні (${counts.upcoming})`],
            ['past', `Минулі (${counts.past})`],
            ['cancelled', `Скасовані (${counts.cancelled})`],
            ['all', `Усі бронювання (${counts.all})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={scope === key}
            className={`profile-tab${scope === key ? ' active' : ''}`}
            onClick={() => {
              setHistoryError('');
              setPaymentError('');
              setConfirmCancel(null);
              setScope(key);
              setPage(0);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
    {cancelError && <Alert>{cancelError}</Alert>}
    {cancelNotice && <Alert success>{cancelNotice}</Alert>}
    {paymentError && <Alert>{paymentError}</Alert>}
    {loading ? <p role="status">Завантажуємо бронювання…</p> : historyError ? <Alert>{historyError}</Alert> : <>
      {visibleHistory.length > 0 ? <div className="table-scroll">
        <table>
          <thead><tr><th>Дата візиту</th><th>Тип ресурсу</th><th>Час</th><th>Сума / статус</th><th>Оплата</th><th>Дії</th></tr></thead>
          <tbody>{visibleHistory.map(item => {
            const paymentBooking = paymentBookings?.get(item.id);
            const paymentStatus = item.paymentStatus || paymentBooking?.paymentStatus;
            const paymentLabel = paymentStatus ? statusText(paymentStatus) :
              paymentBookings === null ? 'Завантаження…' : 'Статус недоступний';
            const paymentId = getPaymentId(item) ?? (paymentBooking && getPaymentId(paymentBooking));
            const pendingPayment = item.status === 'PENDING_PAYMENT';
            const { start, deadline } = bookingPaymentWindow({
              ...item,
              createdAt: item.createdAt ?? paymentBooking?.createdAt,
              paymentDeadline: item.paymentDeadline ?? paymentBooking?.paymentDeadline,
            });
                        const latest = deadline ?? start;
            const showPayOnline = user.role === 'USER' && pendingPayment;
            const showRepeat = !pendingPayment && !isUpcomingBooking(item, now) && !isRetiredWorkspace(item.workspace);
            const showCancel = canCancelBooking(item, now);
                        const hasAnyAction = showPayOnline || showRepeat || showCancel;
            const displayStatus = pendingPayment ? item.status : bookingDisplayStatus(item, now);

            return <tr key={item.id}>
              <td>{item.bookingDate}</td><td>{displayWorkspace(item.workspace)}</td>
              <td>{item.startTime?.slice(0, 5) ?? bookingOpenTime}–{item.endTime?.slice(0, 5) ?? bookingCloseTime}</td>
              <td>
                {money(item.totalPrice)}
                <small>
                  <span className={`profile-badge ${statusBadgeTone(displayStatus)}`}>
                    {statusText(displayStatus)}
                  </span>
                </small>
                {pendingPayment && deadline && <small>{paymentDeadlineText(deadline)}</small>}
              </td>
              <td>
                {paymentStatus ? (
                  <span className={`profile-badge ${statusBadgeTone(paymentStatus)}`}>
                    {paymentLabel}
                  </span>
                ) : (
                  paymentLabel
                )}
              </td>

              <td>
                {hasAnyAction ? (
                  <div className="actions">
                    {showPayOnline && <button type="button" className="btn outline small"
                      disabled={busy || !paymentId || latest <= now}
                      onClick={() => { if (paymentId) payOnline(item, paymentId, latest); }}>Оплатити онлайн</button>}
                    {showRepeat && <button className="btn outline small" disabled={busy} onClick={() => onRepeat(item.workspace, item)}>Повторити</button>}
                    {showCancel && <button className="text-button danger" disabled={busy} onClick={() => {
                      setCancelError(''); setCancelNotice(''); setConfirmCancel(item);
                    }}>Скасувати</button>}
                  </div>
                ) : (
                  <span className="muted">—</span>
                )}
                {showPayOnline && (latest <= now || !paymentId) && <small>
                  {latest <= now ? 'Строк оплати минув.' : 'Онлайн-оплата недоступна.'}
                </small>}
              </td>

            </tr>;
          })}</tbody>
        </table>
      </div> : <p className="empty">{scope === 'upcoming' ? 'Майбутніх бронювань немає.' : 'У цьому розділі немає бронювань.'}</p>}
      <Pager page={visiblePage} total={totalPages} change={setPage} />
    </>}
    {canConfirmCancel && confirmCancel && (
      <Modal
        title="Скасування бронювання"
        onClose={() => {
          if (!busy) setConfirmCancel(null);
        }}
      >
        <p>Скасувати бронювання №{confirmCancel.id}?</p>
        {cancelError && <Alert>{cancelError}</Alert>}
        <div className="actions align-right" style={{ marginTop: 24 }}>
          <button
            type="button"
            className="btn outline small"
            disabled={busy}
            onClick={() => setConfirmCancel(null)}
          >
            Залишити
          </button>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => cancel(confirmCancel)}
          >
            {busy ? 'Зачекайте…' : 'Так, скасувати'}
          </button>
        </div>
      </Modal>
    )}
    {subscriptionError && <Alert>{subscriptionError}</Alert>}
    {subCancelError && <Alert>{subCancelError}</Alert>}
    {subCancelNotice && <Alert success>{subCancelNotice}</Alert>}
        {subscriptions.length > 0 && <>
          <div className="profile-history-header">
            <h3>Абонементи</h3>
            <div className="profile-tabs" role="tablist" aria-label="Фільтр абонементів">
              <button
                type="button"
                role="tab"
                aria-selected={subScope === 'current'}
                className={`profile-tab${subScope === 'current' ? ' active' : ''}`}
                onClick={() => setSubScope('current')}
              >
                Активні та майбутні ({currentSubscriptions.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subScope === 'archive'}
                className={`profile-tab${subScope === 'archive' ? ' active' : ''}`}
                onClick={() => setSubScope('archive')}
              >
                Скасовані та завершені ({archiveSubscriptions.length})
              </button>
            </div>
          </div>

          {visibleSubscriptions.length > 0 ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Місце</th>
                    <th>Період</th>
                    <th>Статус</th>
                    <th>Оплата</th>
                    <th>Дії</th>
                  </tr>
                </thead>
                <tbody>{visibleSubscriptions.map(sub => {
                  const isUpcomingSub = sub.status === 'ACTIVE' && sub.startDate > todayStr;
                  const subStatusLabel = isUpcomingSub ? 'Майбутній' : statusText(sub.status);
                  const subStatusTone = isUpcomingSub ? 'warning' : statusBadgeTone(sub.status);
                  const canCancel = canUserCancelSubscription(sub, now);
                  const workspace = workspacesMap.get(sub.workspaceId);
                  const placeLabel = workspace ? displayWorkspace(workspace) : `Місце №${sub.workspaceId}`;

                  return (
                    <tr key={sub.id}>
                      <td>{placeLabel}</td>
                      <td>{sub.startDate} — {sub.endDate}</td>
                      <td>
                        <span className={`profile-badge ${subStatusTone}`}>
                          {subStatusLabel}
                        </span>
                        {sub.status === 'PENDING_PAYMENT' && (() => {
                          const label = subscriptionDeadlineText(sub);
                          return label ? <small style={{ display: 'block', marginTop: 4 }}>{label}</small> : null;
                        })()}
                      </td>
                      <td>
                        {sub.paymentStatus ? (
                          <span className={`profile-badge ${statusBadgeTone(sub.paymentStatus)}`}>
                            {statusText(sub.paymentStatus)}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {canCancel ? (
                          <button
                            type="button"
                            className="text-button danger"
                            disabled={busy}
                            onClick={() => {
                              setSubCancelError('');
                              setSubCancelNotice('');
                              setConfirmCancelSub(sub);
                            }}
                          >
                            Скасувати
                          </button>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          ) : (
            <p className="empty">
              {subScope === 'current' ? 'Активних або майбутніх абонементів немає.' : 'Скасованих або завершених абонементів немає.'}
            </p>
          )}
        </>}
    {canConfirmCancelSub && confirmCancelSub && (
      <Modal
        title="Скасування абонементу"
        onClose={() => {
          if (!busy) setConfirmCancelSub(null);
        }}
      >
        <p>Скасувати абонемент №{confirmCancelSub.id}?</p>
        {subCancelError && <Alert>{subCancelError}</Alert>}
        <div className="actions align-right" style={{ marginTop: 24 }}>
          <button
            type="button"
            className="btn outline small"
            disabled={busy}
            onClick={() => setConfirmCancelSub(null)}
          >
            Залишити
          </button>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => cancelSubscription(confirmCancelSub)}
          >
            {busy ? 'Зачекайте…' : 'Так, скасувати'}
          </button>
        </div>
      </Modal>
    )}
    <p className="muted small-copy">Погодинну бронь можна скасувати щонайменше за 2 години, денну та абонемент — за добу.</p>
  </>;
  return standalone ? content : <Modal title="Мій профіль" onClose={() => { if (!busy) onClose(); }} wide>{content}</Modal>;
}
