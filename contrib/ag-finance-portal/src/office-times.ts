export type OfficeSlot = { day: string; start: string; end: string };
export type OfficeBooking = OfficeSlot & {
  id: string;
  title: string;
  owner: string;
  ownerName: string;
  version: number;
  canEdit?: boolean;
};
export function validOfficeDay(day: string) {
  return (
    /^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(`${day}T12:00:00Z`)) &&
    new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) === day
  );
}
export function officeDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  return ['year', 'month', 'day']
    .map(type => parts.find(part => part.type === type)!.value)
    .join('-');
}
export function shiftOfficeDay(day: string, count: number) {
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
}
export function officeWeek(day: string) {
  return shiftOfficeDay(
    day,
    -(new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7,
  );
}
export function validOfficeSlot(slot: OfficeSlot) {
  return (
    validOfficeDay(slot.day) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.start) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.end) &&
    slot.start < slot.end
  );
}
export function overlapsOffice(a: OfficeSlot, b: OfficeSlot) {
  return a.day === b.day && a.start < b.end && a.end > b.start;
}
export function officeFreeTimes(bookings: OfficeSlot[]) {
  const free: { start: string; end: string }[] = [];
  let start = '00:00';
  for (const booking of [...bookings].sort((a, b) =>
    a.start.localeCompare(b.start),
  )) {
    if (start < booking.start) free.push({ start, end: booking.start });
    if (booking.end > start) start = booking.end;
  }
  if (start < '24:00') free.push({ start, end: '24:00' });
  return free;
}
