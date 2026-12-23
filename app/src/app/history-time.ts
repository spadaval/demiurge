/** How History and Versions say when. */
const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const DAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export const time = (at: number) => TIME.format(at);
export function day(at: number): string {
  const said = DAY.format(at);
  const now = new Date();
  if (said === DAY.format(now)) return "Today";
  now.setDate(now.getDate() - 1);
  return said === DAY.format(now) ? "Yesterday" : said;
}
/** "09:12 to 09:40", or one time when both are the same. */
export function span(startedAt: number, endedAt: number): string {
  const [from, to] = [time(startedAt), time(endedAt)];
  return from === to ? to : `${from} to ${to}`;
}
