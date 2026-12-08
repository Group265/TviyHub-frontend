import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { api } from '../api';
import { errorMessage, isBookingAvailabilityConflict, isUnconfirmedWrite } from '../api/errors';
import type { BookingType, Tariff, User, Workspace } from '../api/types';
import { bookingPayload, bookingPaymentWindow, bookingValidation, displayWorkspace, endTime, money, nextBookingSlot, nextHalfDaySlot, nextWorkingDay, paymentDeadlineText, statusText, venueDateTime, venueToday } from '../booking';
import { getPaymentId, myBookingsPath, startCheckout } from '../checkout';
import { Alert, Icon, Modal, ukrainianFormValidation } from './ui';
import { useVenueClock } from '../useVenueClock';

interface BookingModalProps {
  workspace?: Workspace;
  workspaces: Workspace[];
  user: User;
  tariffs: Tariff[];
  tariffsLoaded: boolean;
  initialType: BookingType;
  initialDate: string;
  initialStart: string;
  initialHours: number;
  onClose: () => void;
  onCreated: () => void;
}
interface Quote { key: string; price: number; available: boolean | null }
interface PaymentSummary { ids: number[]; amount: number; deadline: string | null; latest: string | null }

export function BookingModal({ workspace: initialWorkspace, workspaces, user, tariffs, tariffsLoaded, initialType, initialDate, initialStart, initialHours, onClose, onCreated }: BookingModalProps) {
  const [workspaceId, setWorkspaceId] = useState<number | null>(initialWorkspace?.id ?? null);
  const [type, setType] = useState<BookingType>(initialWorkspace?.type === 'MEETING_ROOM' ? 'HOURLY' : initialType);
  const [initialHalfDay] = useState(() => initialType === 'HALF_DAY' && initialWorkspace?.type !== 'MEETING_ROOM' ? nextHalfDaySlot(initialDate) : null);
  const [date, setDate] = useState(initialHalfDay?.date || initialDate || nextWorkingDay());
  const [start, setStart] = useState(initialHalfDay?.start ?? initialStart);
  const [hours, setHours] = useState(initialType === 'HALF_DAY' && initialWorkspace?.type !== 'MEETING_ROOM' ? 5 : initialHours);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [payment, setPayment] = useState<PaymentSummary | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'desk' | 'stripe'>('desk');
  const [retry, setRetry] = useState(0);
  const now = useVenueClock();
  const paymentHint = useId();
  const stripeAvailable = user.role === 'USER' && import.meta.env.VITE_STRIPE_CHECKOUT_ENABLED === 'true';
  const choices = workspaces.filter(w => type === 'HOURLY' || w.type === 'DESK');
  const workspace = choices.find(w => w.id === workspaceId);
  const validation = bookingValidation(date, start, hours, type, now);
  const payload = useMemo(() => workspace ? bookingPayload(workspace.id, type === 'SUBSCRIPTION' ? 'DAILY' : type, date, start, hours) : null, [workspace?.id, type, date, start, hours]);
  // Never reuse a quote for another desk or time, even during the render before an effect runs.
  const quoteKey = JSON.stringify([workspace?.id, type, date, start, hours]);
  const price = quote?.key === quoteKey ? quote.price : null;
  const available = quote?.key === quoteKey ? quote.available : null;
  const monthlyTariff = tariffs.find(t => t.workspaceType === 'DESK' && t.bookingType === 'SUBSCRIPTION');
    const targetWorkspaceType = workspace?.type ?? 'DESK';
    const availableBookingTypes = useMemo(() => {
      const active = new Set(
<<<<<<< HEAD
        tariffs.filter(t => t.workspaceType === targetWorkspaceType && (t.bookingType !== 'SUBSCRIPTION' || user.role === 'USER')).map(t => t.bookingType),
      );
      if (!tariffsLoaded) {
        return new Set<BookingType>(
          targetWorkspaceType === 'MEETING_ROOM' ? ['HOURLY'] : user.role === 'USER' ? ['HOURLY', 'DAILY', 'SUBSCRIPTION', ...(initialType === 'HALF_DAY' ? ['HALF_DAY' as const] : [])] : ['HOURLY', 'DAILY', ...(initialType === 'HALF_DAY' ? ['HALF_DAY' as const] : [])],
        );
      }
      return active;
    }, [tariffs, targetWorkspaceType, tariffsLoaded, user.role, initialType]);
    const activeType = availableBookingTypes.has(type);
=======
        tariffs.filter(t => t.workspaceType === targetWorkspaceType).map(t => t.bookingType),
      );
      if (active.size === 0) {
        return new Set<BookingType>(
          targetWorkspaceType === 'MEETING_ROOM' ? ['HOURLY'] : ['HOURLY', 'DAILY', 'SUBSCRIPTION'],
        );
      }
      return active;
    }, [tariffs, targetWorkspaceType]);
>>>>>>> 144d9a79b65bd13fd9a9a6deca4bbf5adbe32f32

    useEffect(() => {
      if (!availableBookingTypes.has(type)) {
        const fallback = (['HOURLY', 'HALF_DAY', 'DAILY', 'SUBSCRIPTION'] as BookingType[]).find(t =>
          availableBookingTypes.has(t),
        );
        if (fallback && fallback !== type) {
          setType(fallback);
<<<<<<< HEAD
          if (fallback === 'HALF_DAY') {
            const slot = nextHalfDaySlot(date);
            setDate(slot.date);
            setStart(slot.start);
            setHours(5);
          }
          if (fallback === 'HOURLY' && hours > 4) setHours(1);
        }
      }
    }, [availableBookingTypes, type, hours, date]);
=======
          if (fallback === 'HOURLY' && hours > 4) setHours(1);
        }
      }
    }, [availableBookingTypes, type, hours]);
>>>>>>> 144d9a79b65bd13fd9a9a6deca4bbf5adbe32f32
  useEffect(() => {
    if (success) return;
    setQuote(null); setError('');
    if (!workspace || !payload || validation || !activeType) { setChecking(false); return; }
    const controller = new AbortController(); setChecking(true);
    if (type === 'SUBSCRIPTION') {
      setQuote({ key: quoteKey, price: monthlyTariff ? Number(monthlyTariff.price) : 3500, available: null });
      setChecking(false);
      return () => controller.abort();
    }
    Promise.all([api.price(payload, controller.signal), api.availability(date, type === 'DAILY' ? '09:00' : start, type === 'DAILY' ? '19:00' : endTime(start, hours), controller.signal)])
      .then(([amount, map]) => {
        if (!controller.signal.aborted) {
          if (typeof amount !== 'number' || !Number.isFinite(amount)) {
            setError('Сервіс не повернув вартість бронювання.');
            return;
          }
          const item = map.find(w => w.id === workspace.id);
          if (!item) {
            setError('Сервіс не повернув дані про доступність цього місця.');
            return;
          }
          setQuote({ key: quoteKey, price: amount, available: item.isAvailable });
        }
      })
      .catch(err => { if (!controller.signal.aborted) setError(errorMessage(err, 'Не вдалося перевірити доступність або вартість бронювання.')); })
      .finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [payload, date, start, hours, type, validation, activeType, workspace?.id, quoteKey, retry, success, monthlyTariff?.price]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const currentValidation = bookingValidation(date, start, hours, type);
    if (currentValidation) { setError(currentValidation); return; }
    if (!workspace || !payload || busy || checking || validation || !activeType || price === null || (type !== 'SUBSCRIPTION' && available !== true)) return;
    setBusy(true); setError('');
    let createdPayment: PaymentSummary | null = null;
    try {
      if (type === 'SUBSCRIPTION') {
        const result = await api.subscribe(workspace.id, date);
        const id = getPaymentId(result);
        createdPayment = { ids: id ? [id] : [], amount: price, deadline: null, latest: null };
        setSuccess(`Абонемент №${result.id}: ${displayWorkspace(workspace)}, з ${result.startDate} до ${result.endDate}. ${statusText(result.status)}. Місце утримується до 24 годин.`);
      } else {
        const created = await api.book(payload);
        if (!Array.isArray(created) || !created.length) {
          setError('Сервер не підтвердив створення бронювання. Перевірте історію перед повторною спробою.');
          return;
        }
        const unpaid = created.filter(booking => booking.paymentStatus !== 'PAID');
        if (unpaid.length) {
          const ids = unpaid.map(getPaymentId).filter(id => id !== null);
          const windows = unpaid.map(bookingPaymentWindow);
          const deadline = windows.every(window => window.deadline) ? windows.map(window => window.deadline!).sort()[0] : null;
          const latest = windows.map(window => window.deadline ?? window.start).sort()[0];
          createdPayment = { ids: ids.length === unpaid.length ? ids : [], amount: unpaid.reduce((sum, booking) => sum + Number(booking.totalPrice), 0), deadline, latest };
        }
        const booking = created[0];
        setSuccess(created.length === 1
            ? `Бронювання №${booking.id}: ${displayWorkspace(workspace)}. ${date}, ${type === 'DAILY' ? '09:00–19:00' : type === 'HALF_DAY' ? `${start}–${endTime(start, 5)}` : `${start}–${endTime(start, hours)}`}. ${statusText(booking.status)}.`
            : `Створено бронювання №${created.map(item => item.id).join(', №')}.`);
      }
      setPayment(createdPayment);
      onCreated();
      if (paymentMethod === 'stripe' && createdPayment && canOpenCheckout(createdPayment)) {
        await openCheckout(createdPayment);
      }
    } catch (err) {
      if (isUnconfirmedWrite(err)) {
        const location = type === 'SUBSCRIPTION' ? 'список абонементів' : 'історію бронювань';
        setError(`Не отримано підтвердження від сервісу. Перевірте ${location} перед повторною спробою.`);
      } else {
        setError(errorMessage(err, 'Не вдалося оформити бронювання.'));
      }
      if (type !== 'SUBSCRIPTION' && isBookingAvailabilityConflict(err)) {
        setQuote(current => current?.key === quoteKey ? { ...current, available: false } : current);
      }
    }
    finally { setBusy(false); }
  }
  function canOpenCheckout(details: PaymentSummary | null, time = new Date()) {
    return stripeAvailable && !!details?.ids.length && (!details.latest || details.latest > venueDateTime(time));
  }
  async function openCheckout(details: PaymentSummary) {
    setBusy(true);
    setError('');
    try {
      const url = await startCheckout(details.ids, user.id, type === 'SUBSCRIPTION' ? 'single' : 'batch');
      flushSync(() => { setBusy(false); onClose(); });
      location.assign(url);
    } catch (err) {
      setError(`Не вдалося відкрити сторінку оплати. ${errorMessage(err, 'Спробуйте ще раз.')}`);
      setBusy(false);
    }
  }
  const canPayOnline = canOpenCheckout(payment, now);
  return <Modal className="booking-modal" title={success && payment ? 'Оплата бронювання' : 'Бронювання місця'} onClose={() => { if (!busy) onClose(); }}>
    <p className="eyebrow">Оформлення бронювання · <span>за Київським часом</span></p>
    {success ? <>
      <Alert success>{success}</Alert>
      {payment && paymentMethod === 'desk' ? <div className="form">
        <p className="muted">Оплата в адміністратора готівкою або карткою через термінал.</p>
        <Alert>{payment.deadline ? paymentDeadlineText(payment.deadline) : type === 'SUBSCRIPTION'
          ? 'Сплатіть у адміністратора протягом 24 годин.'
          : 'Сплатіть у адміністратора протягом 24 годин після створення бронювання, але не пізніше його початку.'}</Alert>
        <div className="actions"><a className="btn outline" href={myBookingsPath}>Мої бронювання</a><button className="btn" onClick={onClose}>Готово</button></div>
      </div> : payment ? <div className="form">
        <div className="booking-total"><div><small>Разом до сплати</small><strong>{money(payment.amount)}</strong></div></div>
        {error && <Alert>{error}</Alert>}
        {user.role === 'USER' && <>
          <button type="button" className="btn full" disabled={busy || !canPayOnline}
            onClick={() => { if (!busy && canOpenCheckout(payment)) void openCheckout(payment); }}>
            {busy ? 'Відкриваємо оплату…' : 'Повторити онлайн-оплату'}
          </button>
          {!canPayOnline && <p className="muted">Бронювання створено. Онлайн-оплата для нього недоступна.</p>}
        </>}
        <button type="button" className="btn outline full" onClick={() => { setError(''); setPaymentMethod('desk'); }} disabled={busy}>Оплатити адміністратору</button>
      </div> : <button className="btn full" onClick={onClose}>Готово</button>}
    </> : <>
      <form {...ukrainianFormValidation} className="form" onSubmit={submit}>
        <label>Місце для бронювання<select required disabled={busy} value={workspace?.id ?? ''} onChange={e => setWorkspaceId(Number(e.target.value))}>
          <option value="" disabled>{type === 'HOURLY' ? 'Оберіть стіл або переговорну' : 'Оберіть стіл'}</option>
          <optgroup label="Робочі столи">{choices.filter(w => w.type === 'DESK').map(w => <option key={w.id} value={w.id}>{displayWorkspace(w)}</option>)}</optgroup>
          {type === 'HOURLY' && choices.some(w => w.type === 'MEETING_ROOM') && <optgroup label="Переговорна">{choices.filter(w => w.type === 'MEETING_ROOM').map(w => <option key={w.id} value={w.id}>{displayWorkspace(w)}</option>)}</optgroup>}
        </select></label>
<<<<<<< HEAD
                <label>Формат<select disabled={busy || !availableBookingTypes.size} value={activeType ? type : ''} onChange={e => {
                          const nextType = e.target.value as BookingType;
                          setType(nextType);
                          if (nextType === 'HALF_DAY') {
                            const slot = nextHalfDaySlot(date, now);
                            setDate(slot.date);
                            setStart(slot.start);
=======
                <label>Формат<select disabled={busy} value={type} onChange={e => {
                          const nextType = e.target.value as BookingType;
                          setType(nextType);
                          if (nextType === 'HALF_DAY') {
                            const firstValid = !bookingValidation(date, '09:00', 5, 'HALF_DAY', now) ? '09:00' : '14:00';
                            setStart(firstValid);
>>>>>>> 144d9a79b65bd13fd9a9a6deca4bbf5adbe32f32
                            setHours(5);
                          } else if (nextType === 'HOURLY' && hours > 4) {
                            setHours(1);
                          }
                        }}>
<<<<<<< HEAD
                          {!availableBookingTypes.size && <option value="">Немає доступних тарифів</option>}
=======
>>>>>>> 144d9a79b65bd13fd9a9a6deca4bbf5adbe32f32
                          {availableBookingTypes.has('HOURLY') && <option value="HOURLY">Погодинний</option>}
                          {availableBookingTypes.has('HALF_DAY') && <option value="HALF_DAY">Півдня (5 год.)</option>}
                          {availableBookingTypes.has('DAILY') && <option value="DAILY">Повний день</option>}
                          {user.role === 'USER' && availableBookingTypes.has('SUBSCRIPTION') && <option value="SUBSCRIPTION">Місячний абонемент</option>}
                        </select></label>
        <label>{type === 'SUBSCRIPTION' ? 'Початок абонемента' : 'Дата'}<input type="date" required disabled={busy} min={venueToday(now)} value={date} onChange={e => setDate(e.target.value)} /></label>
                {type === 'HALF_DAY' && (
                  <label>
                    Зміна (5 годин)
                    <select
                      disabled={busy}
                      value={start}
                      onChange={e => {
                        setStart(e.target.value);
                        setHours(5);
                      }}
                    >
                      <option value="09:00" disabled={!!bookingValidation(date, '09:00', 5, 'HALF_DAY', now)}>
                        Перша половина дня (09:00 – 14:00)
                      </option>
                      <option value="14:00" disabled={!!bookingValidation(date, '14:00', 5, 'HALF_DAY', now)}>
                        Друга половина дня (14:00 – 19:00)
                      </option>
                    </select>
                  </label>
                )}
        {type === 'HOURLY' && <div className="form-row"><label>Початок<select disabled={busy} value={start} onChange={e => setStart(e.target.value)}>{Array.from({ length: 10 }, (_, i) => `${String(i + 9).padStart(2, '0')}:00`).map(t => <option key={t} disabled={!!bookingValidation(date, t, 1, 'HOURLY', now)}>{t}</option>)}</select></label><label>Тривалість<select disabled={busy} value={hours} onChange={e => setHours(Number(e.target.value))}>{[1, 2, 3, 4].map(h => <option key={h} value={h} disabled={!!bookingValidation(date, start, h, 'HOURLY', now)}>{h} год.</option>)}</select></label></div>}
        <div className="form-row"><label>Ім’я<input value={user.name} readOnly /></label><label>Номер телефону<input value={user.phone || 'Не вказано'} readOnly /></label></div>
        {workspace?.type === 'MEETING_ROOM' && <p className="muted">Переговорна кімната доступна лише для погодинного бронювання.</p>}
        {type === 'SUBSCRIPTION' && <p className="muted">Один календарний місяць. Наявність місця на весь період перевіряється під час оформлення.</p>}
                {validation && <Alert>{validation}{(type === 'HOURLY' || type === 'HALF_DAY') && <> <button type="button" disabled={busy} className="text-button" onClick={() => {
                  if (type === 'HALF_DAY') {
<<<<<<< HEAD
                    const slot = nextHalfDaySlot(date, now);
                    setDate(slot.date);
                    setStart(slot.start);
                    setHours(5);
=======
                    if (!bookingValidation(date, '14:00', 5, 'HALF_DAY', now)) {
                      setStart('14:00');
                      setHours(5);
                    } else {
                      const slot = nextBookingSlot();
                      setDate(slot.date);
                      setStart('09:00');
                      setHours(5);
                    }
>>>>>>> 144d9a79b65bd13fd9a9a6deca4bbf5adbe32f32
                  } else {
                    const slot = nextBookingSlot();
                    setDate(slot.date);
                    setStart(slot.start);
                    setHours(1);
                  }
                }}>Обрати найближчий час</button></>}</Alert>}
            {error && <Alert>{error}</Alert>}
        {!workspace && <p className="muted" role="status">Оберіть місце зі списку, щоб перевірити наявність і вартість.</p>}
        {available === false && !error && <Alert>Місце недоступне у вибраний час. Оберіть інше місце, дату або час.</Alert>}
        <div className="booking-total"><div><small>Разом до сплати:</small><strong>{checking ? 'Уточнюємо…' : price === null ? '—' : money(price)}</strong></div></div>
        <fieldset className="booking-payment-options" disabled={busy}>
          <legend>Спосіб оплати</legend>
          <label className="payment-option">
            <input type="radio" name="paymentMethod" value="desk" checked={paymentMethod === 'desk'} onChange={() => setPaymentMethod('desk')} />
            Оплатити адміністратору
          </label>
          <label className="payment-option">
            <input type="radio" name="paymentMethod" value="stripe" checked={paymentMethod === 'stripe'} onChange={() => setPaymentMethod('stripe')}
              disabled={!stripeAvailable} aria-describedby={!stripeAvailable ? paymentHint : undefined} />
            Оплатити онлайн (Stripe)
          </label>
          {!stripeAvailable && <p id={paymentHint} className="muted">Онлайн-оплата наразі недоступна.</p>}
        </fieldset>
        <button className="btn full" disabled={!workspace || busy || checking || !!validation || !activeType || price === null || (type !== 'SUBSCRIPTION' && available !== true)}>{busy ? 'Оформлюємо…' : paymentMethod === 'stripe' ? 'Забронювати й оплатити' : 'Забронювати'}<Icon name="imgIconCalendar" /></button>
        {error && type !== 'SUBSCRIPTION' && <button type="button" className="text-button" onClick={() => setRetry(v => v + 1)}>Оновити доступність і вартість</button>}
      </form>
    </>}
  </Modal>;
}
