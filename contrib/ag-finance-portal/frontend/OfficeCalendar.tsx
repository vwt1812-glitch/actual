import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Trans } from 'react-i18next';

import type { User } from '../src/domain.ts';
import {
  officeDate,
  officeFreeTimes,
  officeWeek,
  overlapsOffice,
  shiftOfficeDay,
  validOfficeDay,
  validOfficeSlot,
} from '../src/office-times.ts';
import type { OfficeBooking } from '../src/office-times.ts';

import { t } from './i18n.ts';
import { api } from './shared.ts';

function dateLabel(day: string, weekday = false) {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'UTC',
    ...(weekday ? { weekday: 'long' } : {}),
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${day}T12:00:00Z`));
}
export function OfficeCalendar({
  user,
  refreshKey,
}: {
  user: User;
  refreshKey: unknown;
}) {
  const [day, setDay] = useState(officeDate);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<OfficeBooking | null>(null);
  const [bookings, setBookings] = useState<OfficeBooking[]>([]);
  const [loadedWeek, setLoadedWeek] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const request = useRef({ payload: '', key: '' });
  const week = officeWeek(day);
  useEffect(() => {
    let active = true;
    async function load() {
      if (!active) return;
      setLoading(true);
      try {
        const result = await api<{ bookings: OfficeBooking[] }>(
          `office?from=${week}&to=${shiftOfficeDay(week, 6)}`,
        );
        if (active) {
          setBookings(result.bookings);
          setLoadedWeek(week);
          setError('');
        }
      } catch (e) {
        if (active) {
          setLoadedWeek('');
          setError(
            e instanceof Error
              ? e.message
              : t('Kalender konnte nicht geladen werden. Bitte aktualisieren.'),
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 30000);
    const focus = () => {
      void load();
    };
    window.addEventListener('focus', focus);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', focus);
    };
  }, [week, revision, refreshKey]);
  const slot = { day, start, end };
  const valid = validOfficeSlot(slot) && day >= officeDate();
  const conflicts = bookings.filter(
    booking => booking.id !== editing?.id && overlapsOffice(slot, booking),
  );
  const ready = loadedWeek === week && !loading;
  async function reserve(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy || !valid || conflicts.length || !title.trim()) return;
    setBusy(true);
    setError('');
    setMessage('');
    const payload = JSON.stringify({ ...slot, title: title.trim() });
    if (request.current.payload !== payload) {
      request.current = { payload, key: crypto.randomUUID() };
    }
    try {
      await api(editing ? 'office/update' : 'office/reserve', {
        ...slot,
        title: title.trim(),
        requestKey: request.current.key,
        ...(editing ? { id: editing.id, version: editing.version } : {}),
      });
      setMessage(
        `${dateLabel(day)} · ${start}–${end}: ${editing ? 'Reservierung geändert.' : 'Büro reserviert.'}`,
      );
      setEditing(null);
      setTitle('');
      request.current = { payload: '', key: '' };
      setRevision(value => value + 1);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('Reservierung fehlgeschlagen. Bitte erneut versuchen.'),
      );
      // Refresh changed availability without hiding the actionable conflict message.
      if (e instanceof Error && 'status' in e && e.status === 409) {
        const fresh = await api<{ bookings: OfficeBooking[] }>(
          `office?from=${week}&to=${shiftOfficeDay(week, 6)}`,
        ).catch(() => undefined);
        if (fresh) setBookings(fresh.bookings);
      }
    } finally {
      setBusy(false);
    }
  }
  async function cancel(booking: OfficeBooking) {
    if (
      busy ||
      !window.confirm(
        `${dateLabel(booking.day)}, ${booking.start}–${booking.end}: Reservierung „${booking.title}" stornieren?`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('office/cancel', { id: booking.id, version: booking.version });
      if (editing?.id === booking.id) {
        setEditing(null);
        setTitle('');
      }
      setMessage(t('Reservierung storniert. Die Zeit ist wieder frei.'));
      setRevision(value => value + 1);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('Stornierung fehlgeschlagen. Bitte aktualisieren.'),
      );
    } finally {
      setBusy(false);
    }
  }
  const days = Array.from({ length: 7 }, (_, index) =>
    shiftOfficeDay(week, index),
  );
  const entries = bookings.filter(booking => booking.day === day);
  const free = officeFreeTimes(entries);
  return (
    <div className="office-calendar">
      <section className="office-overview" aria-label={t('Wochenübersicht')}>
        <div className="office-overview-heading">
          <div>
            <h2>
              {dateLabel(week)}–{dateLabel(days[6])}
            </h2>
            <p>
              <Trans>Tag auswählen und freie Zeiten sehen.</Trans>
            </p>
          </div>
          <button
            className="quiet"
            disabled={loading || busy}
            onClick={() => setRevision(value => value + 1)}
          >
            <Trans>Kalender aktualisieren</Trans>
          </button>
        </div>
        <div className="office-week-controls">
          <button
            className="quiet"
            disabled={busy || week <= '2000-01-08'}
            onClick={() => setDay(shiftOfficeDay(day, -7))}
          >
            <Trans>Vorige Woche</Trans>
          </button>
          <button
            className="quiet"
            disabled={busy}
            onClick={() => setDay(officeDate())}
          >
            <Trans>Heute</Trans>
          </button>
          <button
            className="quiet"
            disabled={busy || week >= '2099-12-20'}
            onClick={() => setDay(shiftOfficeDay(day, 7))}
          >
            <Trans>Nächste Woche</Trans>
          </button>
        </div>
        <div
          className="office-week-strip"
          role="group"
          aria-label={t('Wochentag auswählen')}
        >
          {days.map(date => {
            const count = bookings.filter(
              booking => booking.day === date,
            ).length;
            return (
              <button
                key={date}
                className={`office-date-button${date === officeDate() ? ' office-is-today' : ''}`}
                aria-pressed={date === day}
                aria-label={dateLabel(date, true)}
                onClick={() => {
                  setDay(date);
                  setMessage('');
                }}
              >
                <span className="office-weekday">
                  {new Intl.DateTimeFormat('de-DE', {
                    timeZone: 'UTC',
                    weekday: 'short',
                  }).format(new Date(`${date}T12:00:00Z`))}
                </span>
                <strong>{date.slice(8)}</strong>
                <small>
                  {loadedWeek !== week
                    ? '…'
                    : count
                      ? `${count} ${t('belegt')}`
                      : t('frei')}
                </small>
              </button>
            );
          })}
        </div>
      </section>
      <div className="office-layout">
        <section
          className="office-week"
          aria-labelledby="office-week-title"
          aria-busy={loading}
        >
          <h2 id="office-week-title">{dateLabel(day, true)}</h2>
          <p className="office-day-caption">
            <Trans>Belegung und freie Zeiten</Trans>
          </p>
          {loadedWeek !== week ? (
            <p role="status">
              <Trans>
                Kalender wird geladen. Bei einem Fehler bitte aktualisieren.
              </Trans>
            </p>
          ) : (
            <>
              {!entries.length ? (
                <div className="office-empty-day">
                  <strong>
                    <Trans>Ganztägig frei</Trans>
                  </strong>
                  <p>
                    <Trans>
                      Für diesen Tag gibt es noch keine Reservierung. Wähle
                      deine gewünschte Zeit im Reservierungsformular.
                    </Trans>
                  </p>
                </div>
              ) : (
                <ul className="office-bookings">
                  {entries.map(booking => (
                    <li key={booking.id}>
                      <div>
                        <strong>
                          {booking.start}–{booking.end}
                        </strong>
                        <span>{booking.title}</span>
                        <small>
                          {booking.ownerName}
                          {booking.owner === user.id
                            ? ` · ${t('Deine Reservierung')}`
                            : ''}
                        </small>
                      </div>
                      {(booking.canEdit ??
                        (booking.owner === user.id ||
                          user.role === 'admin')) && (
                        <div className="office-booking-actions">
                          <button
                            className="quiet"
                            disabled={busy || booking.day < officeDate()}
                            onClick={() => {
                              setEditing(booking);
                              setDay(booking.day);
                              setStart(booking.start);
                              setEnd(booking.end);
                              setTitle(booking.title);
                              setError('');
                              setMessage('');
                              document
                                .getElementById('office-reserve-title')
                                ?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'center',
                                });
                            }}
                            aria-label={`${t('Reservierung bearbeiten')}: ${booking.title}`}
                          >
                            <Trans>Bearbeiten</Trans>
                          </button>
                          <button
                            className="quiet"
                            disabled={busy}
                            onClick={() => void cancel(booking)}
                            aria-label={`${t('Reservierung stornieren')}: ${booking.title}`}
                          >
                            <Trans>Stornieren</Trans>
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {entries.length > 0 && (
                <div className="office-free-windows">
                  <h3>
                    <Trans>Freie Zeitfenster</Trans>
                  </h3>
                  <div>
                    {free.map(time => (
                      <span key={time.start}>
                        {time.start}–{time.end}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <p className="office-refresh-note">
                <Trans>
                  Die Ansicht aktualisiert sich automatisch. Alle Zeiten gelten
                  für Deutschland.
                </Trans>
              </p>
            </>
          )}
        </section>
        <section
          className="office-reserve"
          aria-labelledby="office-reserve-title"
        >
          <h2 id="office-reserve-title">
            {editing ? (
              <Trans>Reservierung bearbeiten</Trans>
            ) : (
              <Trans>Büro reservieren</Trans>
            )}
          </h2>
          {editing && (
            <p>
              {editing.ownerName} ·{' '}
              <Trans>Die ursprüngliche Zuordnung bleibt erhalten.</Trans>
            </p>
          )}
          <p>
            <Trans>
              Alle Mitglieder sehen die Reservierungen. Zeiten gelten für
              Deutschland (Europe/Berlin).
            </Trans>
          </p>
          <form onSubmit={event => void reserve(event)}>
            <label>
              <Trans>Tag</Trans>
              <input
                type="date"
                required
                value={day}
                min="2000-01-01"
                max="2099-12-31"
                onChange={event => {
                  if (validOfficeDay(event.target.value)) {
                    setDay(event.target.value);
                    setMessage('');
                  }
                }}
              />
            </label>
            <div className="office-time-fields">
              <label>
                <Trans>Von</Trans>
                <input
                  type="time"
                  required
                  value={start}
                  onChange={event => setStart(event.target.value)}
                />
              </label>
              <label>
                <Trans>Bis</Trans>
                <input
                  type="time"
                  required
                  value={end}
                  onChange={event => setEnd(event.target.value)}
                />
              </label>
            </div>
            <p
              className={
                ready && valid && !conflicts.length
                  ? 'office-available'
                  : 'office-availability'
              }
              role="status"
            >
              {!ready
                ? t('Verfügbarkeit wird geprüft …')
                : !valid
                  ? t('Tag ab heute und Endzeit nach der Startzeit wählen.')
                  : conflicts.length
                    ? t('In diesem Zeitraum ist das Büro belegt.')
                    : t('Das Büro ist in diesem Zeitraum frei.')}
            </p>
            {conflicts.length > 0 && ready && (
              <ul className="office-conflicts">
                {conflicts.map(booking => (
                  <li key={booking.id}>
                    {booking.start}–{booking.end} · {booking.ownerName}:{' '}
                    {booking.title}
                  </li>
                ))}
              </ul>
            )}
            <label>
              <Trans>Anlass</Trans>
              <input
                required
                maxLength={120}
                value={title}
                placeholder={t('z. B. Büroarbeit oder Besprechung')}
                onChange={event => setTitle(event.target.value)}
              />
            </label>
            <button
              type="submit"
              disabled={
                !ready || !valid || !!conflicts.length || !title.trim() || busy
              }
            >
              <Trans>
                {busy
                  ? 'Wird gespeichert …'
                  : editing
                    ? 'Änderungen speichern'
                    : 'Büro verbindlich reservieren'}
              </Trans>
            </button>
            {editing && (
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => {
                  setEditing(null);
                  setTitle('');
                  setError('');
                  setMessage('');
                  request.current = { payload: '', key: '' };
                }}
              >
                <Trans>Bearbeitung abbrechen</Trans>
              </button>
            )}
          </form>
          {message && (
            <p className="notice" role="status">
              {message}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
